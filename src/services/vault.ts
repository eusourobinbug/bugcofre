import { getRandomBytes } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { toHex } from './bytes';
import {
  type Container,
  type ItemMeta,
  CorruptContainerError,
  OperationAbortedError,
  closeContainer,
  decryptToBase64,
  decryptToFile,
  encryptToContainer,
  openContainer,
  readThumbnail,
  verifyContainer,
} from './cryptoFile';
import type { ValidatedAsset } from './mediaPicker';
import { currentGeneration, getMasterKey, isGenerationActive, registerLockCleanup, releaseNative } from './session';
import { itemsDir, playbackDir, purgePlayback, purgeThirdPartyCaches, safeDelete, tmpDir } from './storage';

export type VaultItem = { id: string; status: 'ok'; meta: ItemMeta } | { id: string; status: 'corrupt' };

const ID_PATTERN = /^[0-9a-f]{32}$/;
const ITEM_EXT = '.ahv';
/** Fotos maiores que isso são decifradas para arquivo temporário em vez de memória. */
const MAX_IN_MEMORY_IMAGE = 48 * 1024 * 1024;
/** Margem livre exigida além do tamanho do arquivo. */
const FREE_SPACE_MARGIN = 64 * 1024 * 1024;
const THUMB_WIDTH = 360;

// Caches que só existem enquanto o cofre está aberto.
const containers = new Map<string, Container>();
const thumbnails = new Map<string, string | null>();

// Avisa as telas quando um item entra ou sai do cofre (só o fato, sem conteúdo).
const changeListeners = new Set<() => void>();
export function onVaultChange(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}
function emitVaultChange(): void {
  changeListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignora
    }
  });
}

registerLockCleanup(() => {
  containers.forEach(closeContainer);
  containers.clear();
  thumbnails.clear();
  purgePlayback();
  // Nenhuma imagem decifrada deve sobreviver em caches do expo-image.
  Image.clearMemoryCache().catch(() => undefined);
  Image.clearDiskCache().catch(() => undefined);
});

const itemFile = (id: string) => new File(itemsDir(), id + ITEM_EXT);

async function getContainer(id: string): Promise<Container> {
  if (!ID_PATTERN.test(id)) throw new CorruptContainerError('id');
  const cached = containers.get(id);
  if (cached) return cached;
  const gen = currentGeneration();
  const c = await openContainer(itemFile(id), getMasterKey());
  if (!isGenerationActive(gen)) {
    closeContainer(c);
    throw new OperationAbortedError();
  }
  containers.set(id, c);
  return c;
}

// --- Listagem --------------------------------------------------------------------

export async function listItems(): Promise<VaultItem[]> {
  const dir = itemsDir();
  if (!dir.exists) return [];
  const ids = dir
    .list()
    .filter((e): e is File => e instanceof File && e.name.endsWith(ITEM_EXT))
    .map((f) => f.name.slice(0, -ITEM_EXT.length))
    .filter((id) => ID_PATTERN.test(id));

  const items: VaultItem[] = [];
  for (const id of ids) {
    try {
      const c = await getContainer(id);
      items.push({ id, status: 'ok', meta: c.meta });
    } catch (e) {
      if (e instanceof OperationAbortedError) throw e;
      items.push({ id, status: 'corrupt' });
    }
  }
  items.sort((a, b) => {
    const ta = a.status === 'ok' ? a.meta.importedAt : 0;
    const tb = b.status === 'ok' ? b.meta.importedAt : 0;
    return tb - ta;
  });
  return items;
}

/** URI data: da miniatura (só na memória). */
export async function loadThumbnail(id: string): Promise<string | null> {
  if (thumbnails.has(id)) return thumbnails.get(id) ?? null;
  const c = await getContainer(id);
  const b64 = await readThumbnail(c);
  const uri = b64 ? `data:image/jpeg;base64,${b64}` : null;
  if (containers.has(id)) thumbnails.set(id, uri);
  return uri;
}

// --- Importação --------------------------------------------------------------------

export type ImportFailure = { reason: string };
export type ImportReport = {
  imported: number;
  failed: ImportFailure[];
  aborted: boolean;
  /** Itens salvos, na ordem, com o ID do asset de origem (quando houver). */
  items: { id: string; sourceAssetId: string | null }[];
};
export type ImportProgress = { index: number; total: number; fraction: number; stage: 'encrypting' | 'verifying' };

async function makeThumbnail(asset: ValidatedAsset): Promise<string | null> {
  if (asset.kind !== 'image') return null;
  let saved: { uri: string; base64?: string } | null = null;
  const ctx = ImageManipulator.manipulate(asset.uri);
  try {
    const ref = await ctx.resize({ width: THUMB_WIDTH }).renderAsync();
    try {
      saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.72, base64: true });
    } finally {
      releaseNative(ref);
    }
    return saved.base64 ?? null;
  } catch {
    return null; // formato que o decodificador nativo não lê: segue sem miniatura
  } finally {
    releaseNative(ctx);
    if (saved?.uri) safeDelete(new File(saved.uri));
  }
}

function describeImportError(e: unknown): string {
  if (e instanceof OperationAbortedError) return 'interrompido ao trancar o cofre';
  if (e instanceof InsufficientSpaceError) return 'espaço insuficiente no aparelho';
  const msg = String((e as Error)?.message ?? '').toLowerCase();
  if (msg.includes('space') || msg.includes('enospc') || msg.includes('no space')) return 'espaço insuficiente no aparelho';
  if (msg.includes('memory') || msg.includes('oom')) return 'memória insuficiente';
  return 'não foi possível ler ou cifrar o arquivo';
}

class InsufficientSpaceError extends Error {}

/**
 * Cifra `asset.uri` no cofre. ATENÇÃO: o arquivo de origem é apagado no fim (é sempre uma
 * cópia temporária no cache do app: do seletor ou feita pelo detector). Nunca passe aqui
 * o arquivo original da galeria.
 */
async function importOne(
  asset: ValidatedAsset,
  gen: number,
  onFraction: (f: number, stage: ImportProgress['stage']) => void,
): Promise<string> {
  const source = new File(asset.uri);
  if (!source.exists) throw new Error('arquivo de origem ausente');
  const size = source.size;
  if (size <= 0) throw new Error('arquivo vazio');
  if (Paths.availableDiskSpace < size + FREE_SPACE_MARGIN) throw new InsufficientSpaceError();

  const id = toHex(getRandomBytes(16));
  const tmp = new File(tmpDir(), id + '.part');
  const shouldAbort = () => !isGenerationActive(gen);
  try {
    const thumb = await makeThumbnail(asset);
    if (shouldAbort()) throw new OperationAbortedError();

    await encryptToContainer({
      source,
      dest: tmp,
      masterKey: getMasterKey(),
      meta: {
        kind: asset.kind,
        mime: asset.mime,
        ext: asset.ext,
        width: asset.width,
        height: asset.height,
        durationMs: asset.durationMs,
        importedAt: Date.now(),
        sourceAssetId: asset.sourceAssetId,
      },
      thumbBase64: thumb,
      onProgress: (f) => onFraction(f, 'encrypting'),
      shouldAbort,
    });

    // Releitura completa do arquivo gravado antes de considerar o item salvo.
    const c = await openContainer(tmp, getMasterKey());
    try {
      const ok = await verifyContainer(c, (f) => onFraction(f, 'verifying'), shouldAbort);
      if (!ok) throw new Error('verificação de integridade falhou');
    } finally {
      closeContainer(c);
    }
    if (shouldAbort()) throw new OperationAbortedError();

    // Rename no mesmo volume: o item aparece inteiro ou não aparece.
    tmp.move(itemFile(id));
    return id;
  } catch (e) {
    safeDelete(tmp);
    throw e;
  } finally {
    // A cópia em claro feita pelo seletor no cache do app.
    safeDelete(source);
  }
}

export async function importAssets(assets: ValidatedAsset[], onProgress: (p: ImportProgress) => void): Promise<ImportReport> {
  const gen = currentGeneration();
  const report: ImportReport = { imported: 0, failed: [], aborted: false, items: [] };
  try {
    for (let i = 0; i < assets.length; i++) {
      if (!isGenerationActive(gen)) {
        report.aborted = true;
        break;
      }
      onProgress({ index: i, total: assets.length, fraction: 0, stage: 'encrypting' });
      try {
        const id = await importOne(assets[i], gen, (fraction, stage) =>
          onProgress({ index: i, total: assets.length, fraction, stage }),
        );
        report.imported += 1;
        report.items.push({ id, sourceAssetId: assets[i].sourceAssetId });
        emitVaultChange(); // a galeria mostra o item assim que ele é guardado
      } catch (e) {
        if (e instanceof OperationAbortedError) {
          report.aborted = true;
          break;
        }
        report.failed.push({ reason: describeImportError(e) });
      }
    }
  } finally {
    for (const a of assets) safeDelete(new File(a.uri));
    purgeThirdPartyCaches();
  }
  return report;
}

// --- Visualização ------------------------------------------------------------------

export type Viewable = { kind: 'image'; uri: string; temporary: boolean } | { kind: 'video'; uri: string; temporary: true };

export async function openForViewing(id: string, onProgress?: (f: number) => void): Promise<Viewable> {
  const gen = currentGeneration();
  const shouldAbort = () => !isGenerationActive(gen);
  const c = await getContainer(id);
  if (c.meta.kind === 'image' && c.meta.size <= MAX_IN_MEMORY_IMAGE) {
    const b64 = await decryptToBase64(c, shouldAbort);
    return { kind: 'image', uri: `data:${c.meta.mime};base64,${b64}`, temporary: false };
  }
  const tmp = new File(playbackDir(), `${toHex(getRandomBytes(12))}.${c.meta.ext}`);
  try {
    await decryptToFile(c, tmp, onProgress, shouldAbort);
  } catch (e) {
    safeDelete(tmp);
    throw e;
  }
  if (shouldAbort()) {
    safeDelete(tmp);
    throw new OperationAbortedError();
  }
  return c.meta.kind === 'video' ? { kind: 'video', uri: tmp.uri, temporary: true } : { kind: 'image', uri: tmp.uri, temporary: true };
}

/**
 * Decifra o item inteiro para um arquivo em `dir` (com a extensão original). Usado para
 * devolver à galeria ou compartilhar, sempre por pedido do usuário. Quem chama apaga.
 */
export async function decryptItemToFile(
  id: string,
  dir: Directory,
  onProgress?: (f: number) => void,
): Promise<{ file: File; meta: ItemMeta }> {
  const gen = currentGeneration();
  const shouldAbort = () => !isGenerationActive(gen);
  const c = await getContainer(id);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const out = new File(dir, `AfterHours_${toHex(getRandomBytes(6))}.${c.meta.ext}`);
  try {
    await decryptToFile(c, out, onProgress, shouldAbort);
    if (shouldAbort()) throw new OperationAbortedError();
  } catch (e) {
    safeDelete(out);
    throw e;
  }
  return { file: out, meta: c.meta };
}

export function releaseViewable(v: Viewable | null): void {
  if (v?.temporary) safeDelete(new File(v.uri));
}

/** Decifra e autentica o item inteiro. */
export async function verifyItem(id: string, onProgress?: (f: number) => void): Promise<boolean> {
  const gen = currentGeneration();
  try {
    const c = await getContainer(id);
    return await verifyContainer(c, onProgress, () => !isGenerationActive(gen));
  } catch (e) {
    if (e instanceof OperationAbortedError) throw e;
    return false;
  }
}

export async function getItemMeta(id: string): Promise<ItemMeta | null> {
  try {
    return (await getContainer(id)).meta;
  } catch {
    return null;
  }
}

/** Remove o item do cofre. Chamado só depois da confirmação do usuário. */
export function deleteItem(id: string): void {
  if (!ID_PATTERN.test(id)) return;
  const c = containers.get(id);
  if (c) closeContainer(c);
  containers.delete(id);
  thumbnails.delete(id);
  safeDelete(itemFile(id));
  emitVaultChange();
}
