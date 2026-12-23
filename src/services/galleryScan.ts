import { getRandomBytes } from 'expo-crypto';
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';

import { nextTick, toHex } from './bytes';
import { OperationAbortedError, fingerprintPlainFile } from './cryptoFile';
import { deleteFromGallery, type GalleryDeleteResult } from './galleryDelete';
import { imageMimeForExtension, videoMimeForExtension, type ValidatedAsset } from './mediaPicker';
import { classifyImage, classifyVideo, getModel, releaseVideoFrames } from './nsfw';
import { saveCheckpoint, type ScanCheckpoint } from './scanState';
import { scoreFor, shouldBlock, type NsfwProbabilities, type SensitivityLevel } from './sensitivity';
import { currentGeneration, isGenerationActive, withSystemUI } from './session';
import { galleryImportDir, purgeThirdPartyCaches, safeDelete } from './storage';
import { getItemMeta, importAssets, type ImportProgress } from './vault';

/*
 * Varredura da galeria com o detector local e movimentação para o cofre.
 * - Fotos, vídeos ou os dois (vídeos: amostragem de quadros, veja nsfw.ts).
 * - Continua com o cofre trancado: só lê a galeria e grava o ponto de retomada com a
 *   chave da análise (scanState.ts). Nada do cofre é aberto durante a varredura.
 * - Nada é movido sem o usuário marcar e confirmar, e mover exige o cofre aberto.
 * - O original só é apagado depois de: cópia cifrada verificada + impressão digital do
 *   original idêntica à da cópia + diálogo de exclusão do próprio sistema.
 */

export type ScanMedia = 'photos' | 'videos' | 'all';

export type ScanHit = {
  assetId: string;
  kind: 'image' | 'video';
  uri: string; // file:// local do original (para miniatura e cópia)
  filename: string;
  width: number;
  height: number;
  /** Duração em segundos (vídeos). */
  duration: number;
  score: number;
  probabilities: NsfwProbabilities;
};

export type ScanProgress = { scanned: number; total: number; hits: number; skipped: number };
export type ScanSummary = ScanProgress & { stopped: 'done' | 'cancelled' };

export type GalleryAccess = 'all' | 'limited' | 'denied';

const PERMISSIONS: Record<ScanMedia, MediaLibrary.GranularPermission[]> = {
  photos: ['photo'],
  videos: ['video'],
  all: ['photo', 'video'],
};

export async function requestGalleryAccess(media: ScanMedia): Promise<GalleryAccess> {
  const perm = await withSystemUI(() => MediaLibrary.requestPermissionsAsync(false, PERMISSIONS[media]));
  if (!perm.granted) return 'denied';
  return perm.accessPrivileges === 'limited' ? 'limited' : 'all';
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.substring(dot + 1).toLowerCase() : '';
}

async function localFileUri(asset: MediaLibrary.Asset): Promise<string | null> {
  if (asset.uri.startsWith('file://')) return asset.uri;
  try {
    // iOS: ph:// → arquivo local. Não baixa do iCloud durante a varredura.
    const info = await MediaLibrary.getAssetInfoAsync(asset, { shouldDownloadFromNetwork: false });
    return info.localUri?.startsWith('file://') ? info.localUri : null;
  } catch {
    return null;
  }
}

function mediaTypes(media: ScanMedia): MediaLibrary.MediaTypeValue[] {
  if (media === 'photos') return [MediaLibrary.MediaType.photo];
  if (media === 'videos') return [MediaLibrary.MediaType.video];
  return [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video];
}

const PAGE = 60;
/** Grava o ponto de retomada a cada N itens (e sempre que acha um suspeito). */
const CHECKPOINT_EVERY = 10;

/**
 * Varre a galeria. Com `resume`, continua do ponto salvo (mesmas suspeitas, mesma posição).
 * Se o processo for encerrado no meio, perde no máximo os últimos CHECKPOINT_EVERY itens.
 */
export async function scanGallery(
  level: SensitivityLevel,
  media: ScanMedia,
  handlers: { onProgress: (p: ScanProgress) => void; onHit: (hit: ScanHit) => void; shouldStop: () => boolean },
  resume?: ScanCheckpoint | null,
): Promise<ScanSummary> {
  await getModel(); // falha cedo se o modelo não carregar

  const hits: ScanHit[] = resume ? [...resume.hits] : [];
  const seen = new Set(hits.map((h) => h.assetId));
  const progress: ScanProgress = resume
    ? { scanned: resume.scanned, total: resume.total, hits: hits.length, skipped: resume.skipped }
    : { scanned: 0, total: 0, hits: 0, skipped: 0 };
  let pageAfter: string | null = resume?.phase === 'done' ? null : (resume?.pageAfter ?? null);
  let startIndex = resume?.phase === 'done' ? 0 : (resume?.indexInPage ?? 0);
  let sinceSave = 0;

  const checkpoint = (phase: ScanCheckpoint['phase'], indexInPage: number) =>
    saveCheckpoint({ v: 2, level, media, phase, pageAfter, indexInPage, ...progress, hits, updatedAt: Date.now() }).catch(
      () => undefined,
    );

  try {
    for (;;) {
      if (handlers.shouldStop()) {
        await checkpoint('paused', startIndex);
        return { ...progress, stopped: 'cancelled' };
      }

      const page = await MediaLibrary.getAssetsAsync({
        mediaType: mediaTypes(media),
        first: PAGE,
        after: pageAfter ?? undefined,
        sortBy: [[MediaLibrary.SortBy.creationTime, false]],
      });
      progress.total = page.totalCount;

      for (let i = startIndex; i < page.assets.length; i++) {
        if (handlers.shouldStop()) {
          await checkpoint('paused', i);
          return { ...progress, stopped: 'cancelled' };
        }
        const asset = page.assets[i];
        let found = false;
        try {
          const isVideo = asset.mediaType === MediaLibrary.MediaType.video;
          const ext = extensionOf(asset.filename);
          const uri = await localFileUri(asset);
          const supported = isVideo ? videoMimeForExtension(ext) : imageMimeForExtension(ext);
          if (!uri || !supported) {
            progress.skipped += 1;
          } else {
            const probabilities = isVideo
              ? await classifyVideo(
                  uri,
                  asset.duration,
                  (p) => scoreFor(p, level),
                  (p) => shouldBlock(p, level),
                )
              : await classifyImage(uri);
            // Na retomada a galeria pode ter mudado e repetir um item: não duplica.
            if (shouldBlock(probabilities, level) && !seen.has(asset.id)) {
              const hit: ScanHit = {
                assetId: asset.id,
                kind: isVideo ? 'video' : 'image',
                uri,
                filename: asset.filename,
                width: asset.width,
                height: asset.height,
                duration: isVideo ? asset.duration || 0 : 0,
                score: scoreFor(probabilities, level),
                probabilities,
              };
              seen.add(asset.id);
              hits.push(hit);
              progress.hits = hits.length;
              handlers.onHit(hit);
              found = true;
            }
          }
        } catch {
          progress.skipped += 1; // formato que o decodificador não lê, arquivo sumiu etc.
        }
        progress.scanned += 1;
        handlers.onProgress({ ...progress });
        sinceSave += 1;
        if (found || sinceSave >= CHECKPOINT_EVERY) {
          sinceSave = 0;
          await checkpoint('running', i + 1);
        }
        await nextTick(); // mantém a interface responsiva
      }

      startIndex = 0;
      if (!page.hasNextPage || !page.endCursor) break;
      pageAfter = page.endCursor;
    }
    purgeThirdPartyCaches();
    await checkpoint('done', 0);
    return { ...progress, stopped: 'done' };
  } finally {
    releaseVideoFrames();
  }
}

export type MoveReport = {
  imported: number;
  failed: number;
  aborted: boolean;
  /** Originais apagados pelo sistema; null se nenhum chegou a ser pedido. */
  originalsDeleted: boolean | null;
  /** Itens guardados cujo original não pôde ser comprovado idêntico (mantidos na galeria). */
  keptOriginals: number;
  /** Resultado conferido da exclusão dos originais, quando foi pedida. */
  deleteResult?: GalleryDeleteResult;
};

/** Copia, cifra e verifica cada item marcado; depois pede ao sistema para apagar os originais. */
export async function moveHitsToVault(
  hits: ScanHit[],
  onProgress: (p: ImportProgress | { stage: 'comparing' | 'deleting' }) => void,
): Promise<MoveReport> {
  const gen = currentGeneration();
  const dir = galleryImportDir();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });

  // 1. Cópias temporárias (o importador apaga a origem; o original fica intacto).
  const assets: ValidatedAsset[] = [];
  const originalUri = new Map<string, string>();
  let failed = 0;
  for (const h of hits) {
    const ext = extensionOf(h.filename);
    const isVideo = h.kind === 'video';
    const mime = isVideo ? videoMimeForExtension(ext) : imageMimeForExtension(ext);
    if (!mime) {
      failed += 1;
      continue;
    }
    try {
      const copy = new File(dir, `${toHex(getRandomBytes(12))}.${ext}`);
      new File(h.uri).copy(copy);
      originalUri.set(h.assetId, h.uri);
      assets.push({
        uri: copy.uri,
        kind: isVideo ? 'video' : 'image',
        mime,
        ext,
        width: h.width,
        height: h.height,
        durationMs: isVideo && h.duration ? Math.round(h.duration * 1000) : null,
        sourceAssetId: h.assetId,
        declaredSize: null,
      });
    } catch {
      failed += 1;
    }
  }

  // 2. Cifra + releitura completa de cada item (mesmo caminho da importação manual).
  const report = await importAssets(assets, onProgress);
  failed += report.failed.length;
  const base = { imported: report.imported, failed, aborted: report.aborted };
  if (report.aborted || !isGenerationActive(gen)) return { ...base, aborted: true, originalsDeleted: null, keptOriginals: report.imported };

  // 3. O original ainda é idêntico ao que foi guardado?
  onProgress({ stage: 'comparing' });
  const toDelete: string[] = [];
  let keptOriginals = 0;
  for (const item of report.items) {
    const src = item.sourceAssetId ? originalUri.get(item.sourceAssetId) : undefined;
    const meta = await getItemMeta(item.id);
    try {
      if (!src || !meta) throw new Error('sem referência');
      const fp = await fingerprintPlainFile(new File(src), () => !isGenerationActive(gen));
      if (fp.size === meta.size && fp.fingerprint === meta.fingerprint) toDelete.push(item.sourceAssetId!);
      else keptOriginals += 1;
    } catch (e) {
      if (e instanceof OperationAbortedError) return { ...base, aborted: true, originalsDeleted: null, keptOriginals: report.imported };
      keptOriginals += 1;
    }
  }
  for (const a of assets) safeDelete(new File(a.uri));

  // 4. Diálogo de exclusão do sistema (uma confirmação para todas).
  if (toDelete.length === 0) return { ...base, originalsDeleted: null, keptOriginals };
  onProgress({ stage: 'deleting' });
  const del = await deleteFromGallery(toDelete);
  return {
    ...base,
    originalsDeleted: del.remaining === 0 ? true : del.deleted > 0 ? true : false,
    keptOriginals,
    deleteResult: del,
  };
}
