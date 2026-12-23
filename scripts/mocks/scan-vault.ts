// vault.ts não é usado pela varredura em si; só os nomes precisam existir.
export async function getItemMeta() {
  return null;
}
export async function importAssets() {
  return { imported: 0, failed: [], aborted: false, items: [] };
}
export type ImportProgress = { index: number; total: number; fraction: number; stage: 'encrypting' | 'verifying' };
