// Substituto de src/services/storage.ts para o teste de security.ts (sem sistema de arquivos).
let vaultId: string | null = null;

export function readVaultId(): string | null {
  return vaultId;
}
export function writeVaultId(id: string): void {
  vaultId = id;
}
export function hasStoredItems(): boolean {
  return false;
}
