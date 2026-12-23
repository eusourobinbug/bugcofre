// storage.ts reduzido para o teste da varredura: pasta temporária no disco do PC.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { File } from 'expo-file-system';

export const __dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afterhours-scan-'));

export const vaultDir = () => __dir;
export const galleryImportDir = () => ({ exists: true, create() {} });
export function purgeThirdPartyCaches() {}
export function safeDelete(f: File) {
  try {
    if (f.exists) f.delete();
  } catch {
    // ignora
  }
}
