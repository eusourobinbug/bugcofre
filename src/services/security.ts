import { scryptAsync } from '@noble/hashes/scrypt.js';
import { AESEncryptionKey, AESKeySize, getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';

import { openFromBase64, sealToBase64 } from './aead';
import { fromBase64, toBase64, toHex, utf8, wipe } from './bytes';
import { getMasterKey, lockSession, releaseNative, startSession } from './session';
import { hasStoredItems, readVaultId, writeVaultId } from './storage';

/*
 * Modelo de chaves
 * ----------------
 * MK  chave-mestra AES-256 aleatória (CSPRNG nativo). Nunca é derivada do PIN.
 * KEK = scrypt(PIN, salt aleatório de 16 bytes, N calibrado no aparelho, r=8, p=1).
 * SecureStore guarda AES-256-GCM(KEK, MK) com AAD fixo. Se o PIN estiver errado a tag
 * GCM não confere: é assim que o PIN é verificado; não existe hash do PIN guardado.
 *
 * Chave de recuperação: 16 caracteres aleatórios (Crockford base32, 80 bits) mostrados
 * uma única vez. RKEK = scrypt(chave, outro salt). O SecureStore guarda
 * AES-256-GCM(RKEK, MK). A chave em si nunca é gravada. Com ela é possível abrir a MK
 * e embrulhá-la de novo com um PIN novo, sem perder nenhum arquivo.
 *
 * O SecureStore é cifrado pelo Keychain (iOS) / Android Keystore e configurado como
 * "WHEN_UNLOCKED_THIS_DEVICE_ONLY": não migra em backup e não sai do aparelho.
 * Um PIN de 4 dígitos tem só 10.000 combinações; nenhum KDF torna isso forte contra
 * quem conseguir extrair o SecureStore. O KDF encarece cada tentativa; o limite de
 * tentativas e o Keystore protegem contra tentativas no próprio app.
 */

const SS: SecureStore.SecureStoreOptions = {
  keychainService: 'afterhours.vault',
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const K = {
  kdf: 'ah_v1_kdf',
  wrappedMk: 'ah_v1_wrapped_mk',
  mkCheck: 'ah_v1_mk_check',
  vaultId: 'ah_v1_vault_id',
  throttle: 'ah_v1_throttle',
  bioEnabled: 'ah_v1_bio_enabled',
  recovery: 'ah_v1_recovery',
  recoverySeen: 'ah_v1_recovery_seen',
} as const;

const MK_AAD = utf8('AfterHours/mk/v1');
const RECOVERY_AAD = utf8('AfterHours/mk-recovery/v1');
// Valor de verificação cifrado com a MK: confirma que uma MK vinda da biometria ou da
// chave de recuperação é a certa.
const CHECK_AAD = utf8('AfterHours/mk-check/v1');
const CHECK_PLAIN = utf8('afterhours-key-check');
export const PIN_LENGTH = 4;

async function checkMasterKey(mk: AESEncryptionKey): Promise<boolean> {
  const check = await SecureStore.getItemAsync(K.mkCheck, SS);
  if (!check) return false;
  try {
    wipe(await openFromBase64(check, mk, CHECK_AAD));
    return true;
  } catch {
    return false;
  }
}

type KdfParams = { v: 1; alg: 'scrypt'; logN: number; r: number; p: number; salt: string };
type RecoveryRecord = KdfParams & { wrapped: string };

// --- Estado do cofre -------------------------------------------------------------

export type VaultStatus = { state: 'needs-setup'; orphanItems: boolean } | { state: 'locked' };

/**
 * No iOS o Keychain sobrevive à desinstalação do app, mas os arquivos não. O arquivo
 * .vault-id liga os dois: se não bater, as entradas antigas do Keychain são descartadas.
 */
export async function getVaultStatus(): Promise<VaultStatus> {
  const [kdf, wrapped, storedId] = await Promise.all([
    SecureStore.getItemAsync(K.kdf, SS),
    SecureStore.getItemAsync(K.wrappedMk, SS),
    SecureStore.getItemAsync(K.vaultId, SS),
  ]);
  const fileId = readVaultId();
  if (kdf && wrapped && storedId && fileId && storedId === fileId) return { state: 'locked' };

  if (kdf || wrapped || storedId) await wipeSecrets();
  return { state: 'needs-setup', orphanItems: hasStoredItems() };
}

async function wipeSecrets(): Promise<void> {
  await Promise.all(Object.values(K).map((k) => SecureStore.deleteItemAsync(k, SS).catch(() => undefined)));
  await SecureStore.deleteItemAsync(BIO_KEY, BIO_SS).catch(() => undefined);
}

// Cópia da MK protegida por biometria. Serviço separado, como exige o expo-secure-store
// para chaves com requireAuthentication. iOS: biometryCurrentSet; Android: chave do
// Keystore com setUserAuthenticationRequired(true). Mudar as digitais/rosto invalida.
export const BIO_KEY = 'ah_v1_bio_mk';
export const BIO_SS: SecureStore.SecureStoreOptions = {
  keychainService: 'afterhours.biometric',
  keychainAccessible: SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY,
  requireAuthentication: true,
  authenticationPrompt: 'Destrancar o AfterHours',
};

// --- KDF -----------------------------------------------------------------------

const KDF_TARGET_MS = 750;
const LOGN_MIN = 13; // 8 MiB
const LOGN_MAX = 17; // 128 MiB

async function scryptKey(secret: Uint8Array, salt: Uint8Array, logN: number, r: number, p: number) {
  return scryptAsync(secret, salt, { N: 2 ** logN, r, p, dkLen: 32, asyncTick: 16, maxmem: 2 ** 28 });
}

/** Mede o aparelho e escolhe N para ~750 ms por tentativa, dentro de [2^13, 2^17]. */
async function calibrateKdf(): Promise<number> {
  const probe = getRandomBytes(16);
  const started = Date.now();
  const out = await scryptKey(probe, probe, LOGN_MIN, 8, 1);
  wipe(out);
  const elapsed = Math.max(1, Date.now() - started);
  const scale = Math.log2(KDF_TARGET_MS / elapsed);
  return Math.min(LOGN_MAX, Math.max(LOGN_MIN, LOGN_MIN + Math.floor(scale)));
}

function newParams(logN: number): KdfParams {
  return { v: 1, alg: 'scrypt', logN, r: 8, p: 1, salt: toBase64(getRandomBytes(16)) };
}

function parseParams(raw: string): KdfParams {
  const p = JSON.parse(raw) as KdfParams;
  if (p.v !== 1 || p.alg !== 'scrypt' || !Number.isInteger(p.logN) || p.logN < 10 || p.logN > 20 || !p.salt) {
    throw new Error('Parâmetros de KDF inválidos');
  }
  return p;
}

export function isValidPin(pin: string): boolean {
  return typeof pin === 'string' && new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}

function pinBytes(pin: string): Uint8Array {
  if (!isValidPin(pin)) throw new Error('PIN inválido');
  return utf8(pin);
}

async function deriveKey(secret: Uint8Array, params: KdfParams): Promise<AESEncryptionKey> {
  const kekBytes = await scryptKey(secret, fromBase64(params.salt), params.logN, params.r, params.p);
  wipe(secret);
  try {
    return await AESEncryptionKey.import(kekBytes);
  } finally {
    wipe(kekBytes);
  }
}

/** Embrulha a MK com uma chave derivada de `secret` e confere desembrulhando de volta. */
async function wrapMasterKey(mkBytes: Uint8Array, secret: Uint8Array, params: KdfParams, aad: Uint8Array) {
  const kek = await deriveKey(secret, params);
  try {
    const wrapped = await sealToBase64(mkBytes, kek, aad);
    // Ida e volta antes de gravar: se o formato não fechar neste aparelho, a criação
    // falha agora, em vez de o PIN "não funcionar" no próximo login.
    const back = await openFromBase64(wrapped, kek, aad);
    const same = back.length === mkBytes.length && back.every((b, i) => b === mkBytes[i]);
    wipe(back);
    if (!same) throw new Error('Falha ao verificar a chave embrulhada');
    return wrapped;
  } finally {
    releaseNative(kek);
  }
}

/** Abre a MK embrulhada. Retorna null se o segredo estiver errado. */
async function unwrapMasterKey(
  wrapped: string,
  secret: Uint8Array,
  params: KdfParams,
  aad: Uint8Array,
): Promise<AESEncryptionKey | null> {
  const kek = await deriveKey(secret, params);
  let mkBytes: Uint8Array;
  try {
    mkBytes = await openFromBase64(wrapped, kek, aad);
  } catch {
    return null; // tag GCM não confere: segredo errado
  } finally {
    releaseNative(kek);
  }
  try {
    return await AESEncryptionKey.import(mkBytes);
  } finally {
    wipe(mkBytes);
  }
}

// --- Chave de recuperação --------------------------------------------------------

// Crockford base32: sem I, L, O, U (evita confundir com 1 e 0 ao anotar à mão).
const RK_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RECOVERY_KEY_LENGTH = 16;

function generateRecoveryKey(): string {
  const bytes = getRandomBytes(RECOVERY_KEY_LENGTH);
  let out = '';
  // 256 é múltiplo de 32: `& 31` é uniforme, sem viés.
  for (let i = 0; i < bytes.length; i++) out += RK_ALPHABET[bytes[i] & 31];
  wipe(bytes);
  return out;
}

export function formatRecoveryKey(raw: string): string {
  return raw.match(/.{1,4}/g)?.join('-') ?? raw;
}

/** Aceita minúsculas, espaços, hífens e as trocas comuns O→0, I/L→1. */
export function normalizeRecoveryKey(input: string): string | null {
  const s = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (s.length !== RECOVERY_KEY_LENGTH) return null;
  for (const ch of s) if (!RK_ALPHABET.includes(ch)) return null;
  return s;
}

async function buildRecoveryRecord(mkBytes: Uint8Array, logN: number): Promise<{ record: string; key: string }> {
  const key = generateRecoveryKey();
  const params = newParams(logN);
  const wrapped = await wrapMasterKey(mkBytes, utf8(key), params, RECOVERY_AAD);
  const record: RecoveryRecord = { ...params, wrapped };
  return { record: JSON.stringify(record), key: formatRecoveryKey(key) };
}

async function currentLogN(): Promise<number> {
  const raw = await SecureStore.getItemAsync(K.kdf, SS);
  return raw ? parseParams(raw).logN : calibrateKdf();
}

// Chave recém-gerada aguardando ser mostrada. Fica só na memória; se o app for fechado
// antes, a galeria avisa que a chave não foi confirmada e oferece gerar outra.
let pendingRecoveryKey: string | null = null;

export function takePendingRecoveryKey(): string | null {
  const k = pendingRecoveryKey;
  pendingRecoveryKey = null;
  return k;
}

export type RecoveryStatus = 'none' | 'unconfirmed' | 'ok';

export async function getRecoveryStatus(): Promise<RecoveryStatus> {
  const [record, seen] = await Promise.all([
    SecureStore.getItemAsync(K.recovery, SS),
    SecureStore.getItemAsync(K.recoverySeen, SS),
  ]);
  if (!record) return 'none';
  return seen === '1' ? 'ok' : 'unconfirmed';
}

/** O usuário confirmou que anotou a chave mostrada. */
export async function confirmRecoveryKeySaved(): Promise<void> {
  await SecureStore.setItemAsync(K.recoverySeen, '1', SS);
}

/** Gera uma chave nova (a anterior deixa de valer). Exige o cofre aberto. */
export async function rotateRecoveryKey(): Promise<string> {
  const mkBytes = await getMasterKey().bytes();
  try {
    const { record, key } = await buildRecoveryRecord(mkBytes, await currentLogN());
    await SecureStore.deleteItemAsync(K.recoverySeen, SS);
    await SecureStore.setItemAsync(K.recovery, record, SS);
    return key;
  } finally {
    wipe(mkBytes);
  }
}

// --- Criação ---------------------------------------------------------------------

/** Cria o cofre e abre a sessão. A chave de recuperação fica pendente para ser mostrada. */
export async function createVault(pin: string): Promise<void> {
  const logN = await calibrateKdf();
  const params = newParams(logN);
  const mk = await AESEncryptionKey.generate(AESKeySize.AES256);
  try {
    const mkBytes = await mk.bytes();
    let wrapped: string;
    let recovery: { record: string; key: string };
    try {
      wrapped = await wrapMasterKey(mkBytes, pinBytes(pin), params, MK_AAD);
      recovery = await buildRecoveryRecord(mkBytes, logN);
    } finally {
      wipe(mkBytes);
    }

    const check = await sealToBase64(CHECK_PLAIN, mk, CHECK_AAD);

    const vaultId = toHex(getRandomBytes(16));
    await wipeSecrets();
    await SecureStore.setItemAsync(K.kdf, JSON.stringify(params), SS);
    await SecureStore.setItemAsync(K.wrappedMk, wrapped, SS);
    await SecureStore.setItemAsync(K.mkCheck, check, SS);
    await SecureStore.setItemAsync(K.recovery, recovery.record, SS);
    await SecureStore.setItemAsync(K.vaultId, vaultId, SS);
    writeVaultId(vaultId);
    pendingRecoveryKey = recovery.key;
  } catch (e) {
    releaseNative(mk);
    throw e;
  }
  startSession(mk);
}

// --- Limite de tentativas ------------------------------------------------------

type Throttle = { failures: number; lockedUntil: number; lastAttemptAt: number };

/** Atraso após N falhas consecutivas. Nunca bloqueia permanentemente. */
export function delayForFailures(failures: number): number {
  if (failures <= 3) return 0;
  const table = [30, 60, 120, 300];
  const seconds = table[failures - 4] ?? 900;
  return seconds * 1000;
}

async function readThrottle(): Promise<Throttle> {
  const raw = await SecureStore.getItemAsync(K.throttle, SS);
  if (!raw) return { failures: 0, lockedUntil: 0, lastAttemptAt: 0 };
  try {
    const t = JSON.parse(raw) as Throttle;
    // Relógio voltou no tempo: reancora o atraso a partir de agora.
    const now = Date.now();
    if (now < t.lastAttemptAt) {
      t.lockedUntil = now + delayForFailures(t.failures);
      t.lastAttemptAt = now;
      await writeThrottle(t);
    }
    return t;
  } catch {
    return { failures: 0, lockedUntil: 0, lastAttemptAt: 0 };
  }
}

function writeThrottle(t: Throttle): Promise<void> {
  return SecureStore.setItemAsync(K.throttle, JSON.stringify(t), SS);
}

export async function resetThrottle(): Promise<void> {
  await writeThrottle({ failures: 0, lockedUntil: 0, lastAttemptAt: Date.now() });
}

export async function getRetryAt(): Promise<number> {
  const t = await readThrottle();
  return t.lockedUntil > Date.now() ? t.lockedUntil : 0;
}

/**
 * Conta a tentativa ANTES de verificar: matar o app no meio não zera o contador.
 * PIN e chave de recuperação compartilham o mesmo contador.
 */
async function beginAttempt(): Promise<{ ok: true; retryAt: number } | { ok: false; retryAt: number }> {
  const t = await readThrottle();
  const now = Date.now();
  if (t.lockedUntil > now) return { ok: false, retryAt: t.lockedUntil };
  const failures = t.failures + 1;
  const pessimistic: Throttle = { failures, lockedUntil: now + delayForFailures(failures), lastAttemptAt: now };
  await writeThrottle(pessimistic);
  return { ok: true, retryAt: pessimistic.lockedUntil };
}

// --- Desbloqueio -----------------------------------------------------------------

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: 'wrong-pin'; retryAt: number }
  | { ok: false; reason: 'throttled'; retryAt: number }
  | { ok: false; reason: 'interrupted' };

export async function unlockWithPin(pin: string): Promise<UnlockResult> {
  const secret = pinBytes(pin);
  const attempt = await beginAttempt();
  if (!attempt.ok) {
    wipe(secret);
    return { ok: false, reason: 'throttled', retryAt: attempt.retryAt };
  }

  const [paramsRaw, wrapped] = await Promise.all([
    SecureStore.getItemAsync(K.kdf, SS),
    SecureStore.getItemAsync(K.wrappedMk, SS),
  ]);
  if (!paramsRaw || !wrapped) throw new Error('Cofre não configurado');

  const mk = await unwrapMasterKey(wrapped, secret, parseParams(paramsRaw), MK_AAD);
  if (!mk) return { ok: false, reason: 'wrong-pin', retryAt: attempt.retryAt };

  await resetThrottle();
  // Se o app saiu de foco enquanto o KDF rodava, não abre o cofre "por trás".
  if (AppState.currentState !== 'active') {
    releaseNative(mk);
    return { ok: false, reason: 'interrupted' };
  }
  startSession(mk);
  return { ok: true };
}

export type RecoverResult =
  | { ok: true }
  | { ok: false; reason: 'invalid-key-format' | 'invalid-pin' | 'not-configured' | 'interrupted' }
  | { ok: false; reason: 'wrong-key' | 'throttled'; retryAt: number };

/**
 * Usa a chave de recuperação para definir um PIN novo. Os arquivos não mudam: a mesma
 * MK é embrulhada de novo. A chave usada é trocada por uma nova, mostrada em seguida.
 */
export async function recoverWithKey(input: string, newPin: string): Promise<RecoverResult> {
  const key = normalizeRecoveryKey(input);
  if (!key) return { ok: false, reason: 'invalid-key-format' };
  if (!isValidPin(newPin)) return { ok: false, reason: 'invalid-pin' };

  const recordRaw = await SecureStore.getItemAsync(K.recovery, SS);
  if (!recordRaw) return { ok: false, reason: 'not-configured' };
  const record = JSON.parse(recordRaw) as RecoveryRecord;
  const params = parseParams(JSON.stringify(record));

  const attempt = await beginAttempt();
  if (!attempt.ok) return { ok: false, reason: 'throttled', retryAt: attempt.retryAt };

  const mk = await unwrapMasterKey(record.wrapped, utf8(key), params, RECOVERY_AAD);
  if (!mk || !(await checkMasterKey(mk))) {
    if (mk) releaseNative(mk);
    return { ok: false, reason: 'wrong-key', retryAt: attempt.retryAt };
  }

  try {
    const mkBytes = await mk.bytes();
    try {
      const pinParams = newParams(await currentLogN());
      const wrapped = await wrapMasterKey(mkBytes, pinBytes(newPin), pinParams, MK_AAD);
      const next = await buildRecoveryRecord(mkBytes, pinParams.logN);
      // Ordem: PIN novo primeiro. Se o app morrer entre as gravações, a chave antiga
      // continua valendo e nada fica inacessível.
      await SecureStore.setItemAsync(K.kdf, JSON.stringify(pinParams), SS);
      await SecureStore.setItemAsync(K.wrappedMk, wrapped, SS);
      await SecureStore.deleteItemAsync(K.recoverySeen, SS);
      await SecureStore.setItemAsync(K.recovery, next.record, SS);
      pendingRecoveryKey = next.key;
    } finally {
      wipe(mkBytes);
    }
  } catch (e) {
    releaseNative(mk);
    throw e;
  }

  await resetThrottle();
  if (AppState.currentState !== 'active') {
    // O PIN já foi trocado; a chave nova será mostrada no próximo desbloqueio.
    releaseNative(mk);
    return { ok: false, reason: 'interrupted' };
  }
  startSession(mk);
  return { ok: true };
}

/** Usado pela biometria: importa a MK lida do SecureStore protegido. */
export async function unlockWithMasterKeyBytes(mkBytes: Uint8Array): Promise<boolean> {
  let mk: AESEncryptionKey;
  try {
    mk = await AESEncryptionKey.import(mkBytes);
  } finally {
    wipe(mkBytes);
  }
  if (!(await checkMasterKey(mk)) || AppState.currentState !== 'active') {
    releaseNative(mk);
    return false;
  }
  await resetThrottle();
  startSession(mk);
  return true;
}

export async function exportSessionKeyBytes(): Promise<Uint8Array> {
  return getMasterKey().bytes();
}

export async function isBiometricFlagSet(): Promise<boolean> {
  return (await SecureStore.getItemAsync(K.bioEnabled, SS)) === '1';
}

export async function setBiometricFlag(enabled: boolean): Promise<void> {
  if (enabled) await SecureStore.setItemAsync(K.bioEnabled, '1', SS);
  else await SecureStore.deleteItemAsync(K.bioEnabled, SS);
}

export function lockNow(): void {
  lockSession();
}
