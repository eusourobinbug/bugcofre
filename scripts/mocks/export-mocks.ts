// Mocks do teste de exportação (exportItems.ts): cofre, armazenamento, cryptoFile e
// compartilhamento. Usam arquivos reais numa pasta temporária do PC.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

import { File } from 'expo-file-system';

export const __root = fs.mkdtempSync(path.join(os.tmpdir(), 'afterhours-export-'));

// --- storage ---
const dir = (name: string) => {
  const p = path.join(__root, name);
  return {
    path: p,
    uri: pathToFileURL(p).href,
    get exists() {
      return fs.existsSync(p);
    },
  };
};
export const playbackDir = () => dir('playback');
export const shareDir = () => dir('share');
export function purgeShared() {
  fs.rmSync(shareDir().path, { recursive: true, force: true });
}
export function safeDelete(f: File) {
  try {
    if (f.exists) f.delete();
  } catch {
    // ignora
  }
}

// --- cryptoFile ---
export class OperationAbortedError extends Error {}
export async function fingerprintPlainFile(f: File) {
  const b = f.bytesSync();
  return { size: b.length, fingerprint: createHash('sha256').update(b).digest('hex') };
}
export const fingerprintOf = (s: string) => createHash('sha256').update(Buffer.from(s)).digest('hex');

// --- vault ---
export type FakeItem = { content: string; sourceAssetId: string | null; verifyOk: boolean; ext: string; mime: string };
export const __items = new Map<string, FakeItem>();
export const __decryptFail = new Set<string>();

export async function getItemMeta(id: string) {
  const it = __items.get(id);
  if (!it) return null;
  return {
    size: Buffer.byteLength(it.content),
    fingerprint: fingerprintOf(it.content),
    sourceAssetId: it.sourceAssetId,
    ext: it.ext,
    mime: it.mime,
  };
}
export async function verifyItem(id: string) {
  return __items.get(id)?.verifyOk ?? false;
}
export async function decryptItemToFile(id: string, d: { path: string }) {
  if (__decryptFail.has(id)) throw new Error('falha ao decifrar');
  const it = __items.get(id)!;
  fs.mkdirSync(d.path, { recursive: true });
  const file = new File(path.join(d.path, `AfterHours_${id}.${it.ext}`));
  file.write(it.content);
  return { file, meta: await getItemMeta(id) };
}

// --- expo-sharing ---
export const __shared: { uri: string; mimeType?: string; existed: boolean }[] = [];
export async function isAvailableAsync() {
  return true;
}
export async function shareAsync(uri: string, o: { mimeType?: string }) {
  __shared.push({ uri, mimeType: o.mimeType, existed: new File(uri).exists });
}
