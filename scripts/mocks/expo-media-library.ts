// Galeria falsa para testar a varredura: fotos e vídeos, paginação por deslocamento como no Android.
export const MediaType = { photo: 'photo', video: 'video' } as const;
export const SortBy = { creationTime: 'creationTime' } as const;

export type Asset = {
  id: string;
  uri: string;
  filename: string;
  width: number;
  height: number;
  mediaType: 'photo' | 'video';
  duration: number;
};

export const __gallery: Asset[] = [];
/** N fotos (a0…) e V vídeos (v0…), intercalados: um vídeo a cada 3 itens enquanto houver. */
export function __setGallery(n: number, videos = 0) {
  __gallery.length = 0;
  let p = 0;
  let v = 0;
  while (p < n || v < videos) {
    if (v < videos && (__gallery.length % 3 === 2 || p >= n)) {
      __gallery.push({ id: `v${v}`, uri: `file:///galeria/v${v}.mp4`, filename: `VID_${v}.mp4`, width: 1920, height: 1080, mediaType: 'video', duration: 20 + v * 40 });
      v++;
    } else {
      __gallery.push({ id: `a${p}`, uri: `file:///galeria/${p}.jpg`, filename: `IMG_${p}.jpg`, width: 100, height: 100, mediaType: 'photo', duration: 0 });
      p++;
    }
  }
}

export const __permissions: string[][] = [];
export async function requestPermissionsAsync(_writeOnly: boolean, granular: string[]) {
  __permissions.push(granular);
  return { granted: true, accessPrivileges: 'all' };
}

export async function getAssetsAsync(o: { first: number; after?: string; mediaType: string[] }) {
  const list = __gallery.filter((a) => o.mediaType.includes(a.mediaType));
  const start = o.after ? Number(o.after) : 0;
  const assets = list.slice(start, start + o.first);
  const end = start + assets.length;
  return { assets, endCursor: String(end), hasNextPage: end < list.length, totalCount: list.length };
}

// Para o teste de exportação: originais na galeria (id → file://), criados e apagados.
export const __assetFiles = new Map<string, string>();
export const __created: { uri: string; content: string }[] = [];
export const __deleted: string[][] = [];
export const __deleteResult = { value: true };

export async function getAssetInfoAsync(id: string) {
  const localUri = __assetFiles.get(id);
  if (!localUri) throw new Error('asset não encontrado');
  return { id, localUri };
}
export async function createAssetAsync(uri: string) {
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  __created.push({ uri, content: fs.readFileSync(fileURLToPath(uri), 'utf8') });
  return { id: `new${__created.length}` };
}
/** Comportamento do diálogo do sistema: apaga de verdade, diz que apagou sem apagar, ou recusa. */
export const __systemDelete = { mode: 'deletes' as 'deletes' | 'lies' | 'refuses' };
export async function deleteAssetsAsync(ids: string[]) {
  __deleted.push(ids);
  if (__systemDelete.mode === 'refuses') throw new Error("User didn't grant write permission to requested files.");
  if (__systemDelete.mode === 'deletes' && __deleteResult.value) ids.forEach((id) => __assetFiles.delete(id));
  return __deleteResult.value;
}
