import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

import { OperationAbortedError, fingerprintPlainFile } from './cryptoFile';
import { deleteFromGallery, type GalleryDeleteResult } from './galleryDelete';
import { currentGeneration, isGenerationActive, registerLockCleanup, withSystemUI } from './session';
import { playbackDir, purgeShared, safeDelete, shareDir } from './storage';
import { decryptItemToFile, getItemMeta, verifyItem } from './vault';

/*
 * Ações sobre vários itens do cofre, sempre por pedido explícito do usuário:
 * - conferir quais originais ainda estão na galeria e apagá-los (um diálogo do sistema);
 * - devolver itens à galeria (cópia decifrada → galeria; o item só sai do cofre se o
 *   usuário confirmar depois);
 * - compartilhar com outro app pela folha de compartilhamento do sistema.
 * Nada é enviado pelo próprio AfterHours: no compartilhamento, quem recebe é o app que o
 * usuário escolher.
 */

registerLockCleanup(purgeShared);

const ALL_MEDIA: MediaLibrary.GranularPermission[] = ['photo', 'video'];

async function galleryAccess(): Promise<boolean> {
  const perm = await withSystemUI(() => MediaLibrary.requestPermissionsAsync(false, ALL_MEDIA));
  return perm.granted;
}

export type OriginalsCheck = {
  /** Originais ainda na galeria e idênticos à cópia íntegra do cofre. */
  found: { id: string; assetId: string }[];
  /** Ainda na galeria, mas diferentes da cópia (editados/convertidos): não serão apagados. */
  different: number;
  /** Itens cujo original não tem identificador (importados de outro jeito). */
  unknown: number;
  denied: boolean;
};

/** Procura, entre os itens dados, os originais que ainda estão na galeria do aparelho. */
export async function findOriginalsInGallery(
  ids: string[],
  onProgress: (done: number, total: number) => void,
): Promise<OriginalsCheck> {
  const gen = currentGeneration();
  const shouldAbort = () => !isGenerationActive(gen);
  const result: OriginalsCheck = { found: [], different: 0, unknown: 0, denied: false };
  if (!(await galleryAccess())) return { ...result, denied: true };

  for (let i = 0; i < ids.length; i++) {
    if (shouldAbort()) throw new OperationAbortedError();
    onProgress(i, ids.length);
    const meta = await getItemMeta(ids[i]);
    if (!meta?.sourceAssetId) {
      result.unknown += 1;
      continue;
    }
    let info: MediaLibrary.AssetInfo | null = null;
    try {
      info = await MediaLibrary.getAssetInfoAsync(meta.sourceAssetId, { shouldDownloadFromNetwork: false });
    } catch {
      info = null; // não está mais na galeria
    }
    if (!info?.localUri?.startsWith('file://')) continue;
    try {
      const fp = await fingerprintPlainFile(new File(info.localUri), shouldAbort);
      if (fp.size !== meta.size || fp.fingerprint !== meta.fingerprint) {
        result.different += 1;
        continue;
      }
      // Só apaga o original se a cópia do cofre abre inteira.
      if (!(await verifyItem(ids[i]))) {
        result.different += 1;
        continue;
      }
      result.found.push({ id: ids[i], assetId: meta.sourceAssetId });
    } catch (e) {
      if (e instanceof OperationAbortedError) throw e;
      result.different += 1;
    }
  }
  onProgress(ids.length, ids.length);
  return result;
}

/** Apaga os originais (direto com a permissão especial; senão, diálogo do sistema) e confere. */
export function deleteOriginals(assetIds: string[]): Promise<GalleryDeleteResult> {
  return deleteFromGallery(assetIds);
}

export type RestoreReport = { restored: string[]; failed: number; denied: boolean; aborted: boolean };

/** Devolve cópias decifradas à galeria. Os itens continuam no cofre. */
export async function restoreToGallery(ids: string[], onProgress: (done: number, total: number) => void): Promise<RestoreReport> {
  const report: RestoreReport = { restored: [], failed: 0, denied: false, aborted: false };
  if (!(await galleryAccess())) return { ...report, denied: true };
  const gen = currentGeneration();
  for (let i = 0; i < ids.length; i++) {
    if (!isGenerationActive(gen)) return { ...report, aborted: true };
    onProgress(i, ids.length);
    let file: File | null = null;
    try {
      file = (await decryptItemToFile(ids[i], playbackDir())).file;
      await MediaLibrary.createAssetAsync(file.uri);
      report.restored.push(ids[i]);
    } catch (e) {
      if (e instanceof OperationAbortedError) return { ...report, aborted: true };
      report.failed += 1;
    } finally {
      if (file) safeDelete(file); // a galeria fez a cópia dela
    }
  }
  onProgress(ids.length, ids.length);
  return report;
}

/**
 * Abre a folha de compartilhamento do sistema para cada item, um de cada vez.
 * Retorna quantos foram entregues à folha.
 */
export async function shareItems(ids: string[], onProgress: (done: number, total: number) => void): Promise<number> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Compartilhamento indisponível neste aparelho');
  const gen = currentGeneration();
  let shared = 0;
  for (let i = 0; i < ids.length; i++) {
    if (!isGenerationActive(gen)) break;
    onProgress(i, ids.length);
    const { file, meta } = await decryptItemToFile(ids[i], shareDir());
    try {
      await withSystemUI(() =>
        Sharing.shareAsync(file.uri, {
          mimeType: meta.mime,
          dialogTitle: ids.length > 1 ? `Compartilhar (${i + 1} de ${ids.length})` : 'Compartilhar',
        }),
      );
      shared += 1;
    } catch {
      break; // folha fechada com erro: não insiste nos próximos
    }
  }
  onProgress(ids.length, ids.length);
  return shared;
}
