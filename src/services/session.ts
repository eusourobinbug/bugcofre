import type { AESEncryptionKey } from 'expo-crypto';

// Sessão desbloqueada = a chave-mestra está na memória. Nada daqui é persistido.

export class VaultLockedError extends Error {
  constructor() {
    super('O cofre está trancado.');
    this.name = 'VaultLockedError';
  }
}

type Listener = (unlocked: boolean) => void;
type Cleanup = () => void | Promise<void>;

let masterKey: AESEncryptionKey | null = null;
let generation = 0;
const listeners = new Set<Listener>();
const cleanups = new Set<Cleanup>();

/** Libera o objeto nativo imediatamente (SharedObject.release), sem esperar o GC. */
export function releaseNative(obj: unknown): void {
  try {
    (obj as { release?: () => void } | null)?.release?.();
  } catch {
    // já liberado
  }
}

export function startSession(key: AESEncryptionKey): void {
  if (masterKey) releaseNative(masterKey);
  masterKey = key;
  generation += 1;
  listeners.forEach((l) => l(true));
}

export function isUnlocked(): boolean {
  return masterKey !== null;
}

export function getMasterKey(): AESEncryptionKey {
  if (!masterKey) throw new VaultLockedError();
  return masterKey;
}

/** Identifica a sessão atual; operações longas usam para abortar se o cofre trancar. */
export function currentGeneration(): number {
  return generation;
}

export function isGenerationActive(gen: number): boolean {
  return masterKey !== null && generation === gen;
}

export function lockSession(): void {
  const wasUnlocked = masterKey !== null;
  if (masterKey) releaseNative(masterKey);
  masterKey = null;
  generation += 1;
  cleanups.forEach((fn) => {
    try {
      const r = fn();
      if (r instanceof Promise) r.catch(() => undefined);
    } catch {
      // limpeza é melhor esforço
    }
  });
  if (wasUnlocked) listeners.forEach((l) => l(false));
}

export function onSessionChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function registerLockCleanup(fn: Cleanup): () => void {
  cleanups.add(fn);
  return () => cleanups.delete(fn);
}

// --- Interface do sistema (seletor, biometria, diálogos de exclusão) ----------
// Esses diálogos fazem o AppState ir para inactive/background sem o usuário sair
// do app. Enquanto um deles está aberto por ação explícita, a tela fica coberta,
// mas a sessão não é descartada. Se o app ficar fora de foco por mais que
// SYSTEM_UI_GRACE_MS, a sessão é trancada ao voltar.

export const SYSTEM_UI_GRACE_MS = 3 * 60 * 1000;
let systemUiDepth = 0;
let systemUiEndedAt = 0;

export async function withSystemUI<T>(fn: () => Promise<T>): Promise<T> {
  systemUiDepth += 1;
  try {
    return await fn();
  } finally {
    systemUiDepth -= 1;
    systemUiEndedAt = Date.now();
  }
}

export function isSystemUIActive(): boolean {
  // Pequena margem: no Android o evento "active" pode chegar logo depois do retorno.
  return systemUiDepth > 0 || Date.now() - systemUiEndedAt < 800;
}
