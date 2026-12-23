import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import FileProtection from '../../modules/afterhours-file-protection';

// Layout no sandbox do app:
//   Documents/afterhours-vault/
//     .vault-id          identificador aleatório (liga o cofre às entradas do SecureStore)
//     items/<id>.ahv     itens cifrados e verificados
//     tmp/<id>.part      importações em andamento (cifradas); apagadas em falha e na inicialização
//   Caches/afterhours-playback/   vídeo decifrado temporariamente durante a reprodução

export const vaultDir = () => new Directory(Paths.document, 'afterhours-vault');
export const itemsDir = () => new Directory(vaultDir(), 'items');
export const tmpDir = () => new Directory(vaultDir(), 'tmp');
export const playbackDir = () => new Directory(Paths.cache, 'afterhours-playback');
export const vaultIdFile = () => new File(vaultDir(), '.vault-id');

// Cópias em claro no cache do app: das bibliotecas nativas e as cópias temporárias que o
// detector faz da galeria antes de cifrar.
const THIRD_PARTY_CACHE_DIRS = ['ImagePicker', 'ImageManipulator', 'afterhours-gallery-import'];
export const galleryImportDir = () => new Directory(Paths.cache, 'afterhours-gallery-import');

export type BackupProtection = 'excluded' | 'android-manifest' | 'unavailable';

function ensureDir(dir: Directory): void {
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
}

function protect(dir: Directory): boolean {
  if (Platform.OS !== 'ios' || !FileProtection) return false;
  try {
    return FileProtection.protectDirectory(dir.uri);
  } catch {
    return false;
  }
}

export function safeDelete(target: File | Directory): void {
  try {
    if (target.exists) target.delete();
  } catch {
    // arquivo pode ter sido removido por outro caminho
  }
}

/** Cria a estrutura, aplica exclusão de backup e remove restos de sessões anteriores. */
export function prepareStorage(): BackupProtection {
  ensureDir(vaultDir());
  ensureDir(itemsDir());
  ensureDir(tmpDir());
  ensureDir(playbackDir());

  purgeTemporaryFiles();

  if (Platform.OS === 'android') return 'android-manifest';
  const ok = [vaultDir(), playbackDir()].map(protect).every(Boolean);
  return ok ? 'excluded' : 'unavailable';
}

/** Importações parciais, vídeos decifrados e cópias do seletor/manipulador. */
export function purgeTemporaryFiles(): void {
  for (const dir of [tmpDir(), playbackDir()]) {
    if (!dir.exists) continue;
    for (const entry of dir.list()) safeDelete(entry);
  }
  purgeThirdPartyCaches();
  purgeShared();
}

/**
 * Cópias decifradas entregues a outro app pelo "Compartilhar". Apagadas ao trancar o cofre
 * e ao abrir o app (o outro app já recebeu a cópia dele).
 */
export const shareDir = () => new Directory(Paths.cache, 'afterhours-share');
export function purgeShared(): void {
  safeDelete(shareDir());
}

export function purgeThirdPartyCaches(): void {
  for (const name of THIRD_PARTY_CACHE_DIRS) safeDelete(new Directory(Paths.cache, name));
}

export function purgePlayback(): void {
  const dir = playbackDir();
  if (!dir.exists) return;
  for (const entry of dir.list()) safeDelete(entry);
}

export function readVaultId(): string | null {
  const f = vaultIdFile();
  if (!f.exists) return null;
  try {
    return f.textSync().trim() || null;
  } catch {
    return null;
  }
}

export function writeVaultId(id: string): void {
  ensureDir(vaultDir());
  const f = vaultIdFile();
  if (!f.exists) f.create();
  f.write(id);
}

export function hasStoredItems(): boolean {
  const dir = itemsDir();
  return dir.exists && dir.list().some((e) => e instanceof File && e.name.endsWith('.ahv'));
}
