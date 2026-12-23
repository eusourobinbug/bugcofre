import { AESEncryptionKey, AESKeySize } from 'expo-crypto';
import { File } from 'expo-file-system';

import { openFromBase64, sealToBase64 } from './aead';
import { fromUtf8, utf8, wipe } from './bytes';
import type { ScanHit, ScanMedia } from './galleryScan';
import type { SensitivityLevel } from './sensitivity';
import { getMasterKey, isUnlocked, releaseNative } from './session';
import { safeDelete, vaultDir } from './storage';

/*
 * Ponto de retomada da varredura do detector.
 *
 * A análise continua com a tela bloqueada e o cofre trancado, então o ponto de retomada
 * não pode depender da chave-mestra (que sai da memória ao trancar). Ele é cifrado com
 * uma "chave da análise" própria (AES-256-GCM, AAD próprio):
 * - a chave da análise fica no disco embrulhada pela chave-mestra, então só é obtida com
 *   o cofre aberto (PIN, biometria ou chave de recuperação);
 * - enquanto uma análise está rodando, ela fica na memória mesmo com o cofre trancado.
 *   Ela só abre a lista de suspeitas da galeria; não abre nada do cofre;
 * - sem análise rodando, trancar o cofre a tira da memória.
 *
 * Os arquivos ficam na pasta do cofre (fora de backup).
 */

export type ScanCheckpoint = {
  v: 2;
  level: SensitivityLevel;
  media: ScanMedia;
  /** running = foi interrompida (processo encerrado); paused = o usuário parou; done = terminou. */
  phase: 'running' | 'paused' | 'done';
  /** Cursor da página em andamento (null = primeira página) e posição dentro dela. */
  pageAfter: string | null;
  indexInPage: number;
  scanned: number;
  skipped: number;
  total: number;
  hits: ScanHit[];
  updatedAt: number;
};

const AAD = utf8('AfterHours/scan-state/v2');
const KEY_AAD = utf8('AfterHours/scan-key/v1');
const stateFile = () => new File(vaultDir(), 'scan-state.bin');
const keyFile = () => new File(vaultDir(), 'scan-key.bin');

let scanKey: AESEncryptionKey | null = null;

export function hasScanKey(): boolean {
  return scanKey !== null;
}

/**
 * Deixa a chave da análise na memória. Precisa do cofre aberto, a não ser que ela já
 * esteja carregada. Cofre recriado (arquivo de outra chave-mestra): gera uma nova e
 * descarta o ponto de retomada antigo.
 */
export async function ensureScanKey(): Promise<boolean> {
  if (scanKey) return true;
  if (!isUnlocked()) return false;
  const f = keyFile();
  if (f.exists) {
    let raw: Uint8Array | null = null;
    try {
      raw = await openFromBase64(f.textSync().trim(), getMasterKey(), KEY_AAD);
      scanKey = await AESEncryptionKey.import(raw);
      return true;
    } catch {
      safeDelete(f);
      safeDelete(stateFile());
    } finally {
      if (raw) wipe(raw);
    }
  }
  const key = await AESEncryptionKey.generate(AESKeySize.AES256);
  const raw = await key.bytes();
  try {
    const sealed = await sealToBase64(raw, getMasterKey(), KEY_AAD);
    if (!f.exists) f.create();
    f.write(sealed);
  } finally {
    wipe(raw);
  }
  safeDelete(stateFile()); // um ponto antigo não abriria com a chave nova
  scanKey = key;
  return true;
}

/** Tira a chave da análise da memória (o arquivo continua, embrulhado pela chave-mestra). */
export function releaseScanKey(): void {
  if (scanKey) releaseNative(scanKey);
  scanKey = null;
}

export async function saveCheckpoint(cp: ScanCheckpoint): Promise<void> {
  const key = scanKey;
  if (!key) return;
  const plain = utf8(JSON.stringify(cp));
  try {
    const sealed = await sealToBase64(plain, key, AAD);
    const f = stateFile();
    if (!f.exists) f.create();
    f.write(sealed);
  } finally {
    wipe(plain);
  }
}

export async function loadCheckpoint(): Promise<ScanCheckpoint | null> {
  const f = stateFile();
  if (!f.exists) return null;
  if (!(await ensureScanKey().catch(() => false)) || !scanKey) return null;
  try {
    const plain = await openFromBase64(f.textSync().trim(), scanKey, AAD);
    const cp = JSON.parse(fromUtf8(plain)) as ScanCheckpoint;
    wipe(plain);
    if (cp.v !== 2 || !Array.isArray(cp.hits)) throw new Error('formato');
    return cp;
  } catch {
    // Arquivo danificado ou de uma versão anterior: descarta.
    safeDelete(f);
    return null;
  }
}

export function clearCheckpoint(): void {
  safeDelete(stateFile());
}
