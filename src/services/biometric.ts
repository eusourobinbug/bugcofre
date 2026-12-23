import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { fromBase64, toBase64, wipe } from './bytes';
import {
  BIO_KEY,
  BIO_SS,
  exportSessionKeyBytes,
  isBiometricFlagSet,
  setBiometricFlag,
  unlockWithMasterKeyBytes,
} from './security';
import { withSystemUI } from './session';

// Biometria é conveniência: guarda uma cópia da chave-mestra atrás da biometria do
// sistema. O PIN continua sendo a única forma garantida de abrir o cofre.

export type BiometricAvailability = {
  /** Hardware presente, biometria cadastrada e o SecureStore aceita chaves protegidas. */
  available: boolean;
  enabled: boolean;
  label: string;
  reason?: string;
};

async function biometricLabel(): Promise<string> {
  try {
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      return Platform.OS === 'ios' ? 'Face ID' : 'reconhecimento facial';
    }
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      return Platform.OS === 'ios' ? 'Touch ID' : 'digital';
    }
  } catch {
    // ignora
  }
  return 'biometria';
}

export async function getBiometricAvailability(): Promise<BiometricAvailability> {
  const [hasHardware, enrolled, enabled, label] = await Promise.all([
    LocalAuthentication.hasHardwareAsync().catch(() => false),
    LocalAuthentication.isEnrolledAsync().catch(() => false),
    isBiometricFlagSet(),
    biometricLabel(),
  ]);
  let secureStoreOk = false;
  try {
    secureStoreOk = SecureStore.canUseBiometricAuthentication();
  } catch {
    secureStoreOk = false;
  }
  if (!hasHardware) return { available: false, enabled, label, reason: 'Este aparelho não tem biometria.' };
  if (!enrolled) return { available: false, enabled, label, reason: 'Cadastre uma biometria nas configurações do sistema.' };
  if (!secureStoreOk) return { available: false, enabled, label, reason: 'A biometria deste aparelho não é forte o suficiente para proteger a chave.' };
  return { available: true, enabled, label };
}

export type BiometricResult =
  | { ok: true }
  | { ok: false; reason: 'cancelled' | 'unavailable' | 'invalidated' | 'lockout' | 'failed'; message: string };

const MESSAGES = {
  cancelled: 'Biometria cancelada. O cofre continua trancado.',
  invalidated: 'A biometria do aparelho mudou. Por segurança ela foi desativada: entre com o PIN e reative.',
  lockout: 'A biometria está bloqueada pelo sistema após muitas tentativas. Use o PIN.',
  unavailable: 'Biometria indisponível neste momento. Use o PIN.',
  failed: 'Não foi possível confirmar a biometria. Use o PIN.',
} as const;

function classifyError(e: unknown): BiometricResult {
  const msg = String((e as Error)?.message ?? e).toLowerCase();
  if (msg.includes('cancel')) return { ok: false, reason: 'cancelled', message: MESSAGES.cancelled };
  if (msg.includes('lockout') || msg.includes('locked out') || msg.includes('too many')) {
    return { ok: false, reason: 'lockout', message: MESSAGES.lockout };
  }
  if (msg.includes('invalidat') || msg.includes('permanently')) {
    return { ok: false, reason: 'invalidated', message: MESSAGES.invalidated };
  }
  return { ok: false, reason: 'failed', message: MESSAGES.failed };
}

/** Ativa a biometria. Exige a confirmação biométrica do sistema antes de gravar. */
export async function enableBiometrics(): Promise<BiometricResult> {
  const availability = await getBiometricAvailability();
  if (!availability.available) {
    return { ok: false, reason: 'unavailable', message: availability.reason ?? MESSAGES.unavailable };
  }
  return withSystemUI(async () => {
    // iOS: gravar um item novo com requireAuthentication não pede biometria, então
    // pedimos explicitamente. Android: o próprio Keystore pede ao gravar.
    if (Platform.OS === 'ios') {
      const auth = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Confirme para ativar a biometria',
        cancelLabel: 'Cancelar',
        disableDeviceFallback: true,
      });
      if (!auth.success) {
        if (auth.error === 'lockout') return { ok: false, reason: 'lockout', message: MESSAGES.lockout } as const;
        if (auth.error === 'user_cancel' || auth.error === 'system_cancel' || auth.error === 'app_cancel') {
          return { ok: false, reason: 'cancelled', message: 'Ativação cancelada.' } as const;
        }
        return { ok: false, reason: 'failed', message: MESSAGES.failed } as const;
      }
    }
    const mkBytes = await exportSessionKeyBytes();
    const b64 = toBase64(mkBytes);
    wipe(mkBytes);
    try {
      await SecureStore.deleteItemAsync(BIO_KEY, BIO_SS).catch(() => undefined);
      await SecureStore.setItemAsync(BIO_KEY, b64, BIO_SS);
      await setBiometricFlag(true);
      return { ok: true } as const;
    } catch (e) {
      await SecureStore.deleteItemAsync(BIO_KEY, BIO_SS).catch(() => undefined);
      const r = classifyError(e);
      return r.ok ? r : { ...r, message: r.reason === 'cancelled' ? 'Ativação cancelada.' : r.message };
    }
  });
}

export async function disableBiometrics(): Promise<void> {
  await SecureStore.deleteItemAsync(BIO_KEY, BIO_SS).catch(() => undefined);
  await setBiometricFlag(false);
}

/** Lê a MK protegida (o sistema mostra o prompt) e abre a sessão. */
export async function unlockWithBiometrics(): Promise<BiometricResult> {
  if (!(await isBiometricFlagSet())) return { ok: false, reason: 'unavailable', message: MESSAGES.unavailable };
  return withSystemUI(async () => {
    let value: string | null;
    try {
      value = await SecureStore.getItemAsync(BIO_KEY, BIO_SS);
    } catch (e) {
      const r = classifyError(e);
      if (!r.ok && r.reason === 'invalidated') await disableBiometrics();
      return r;
    }
    if (!value) {
      // Chave invalidada pelo sistema (biometria alterada) ou apagada.
      await disableBiometrics();
      return { ok: false, reason: 'invalidated', message: MESSAGES.invalidated } as const;
    }
    const opened = await unlockWithMasterKeyBytes(fromBase64(value));
    if (!opened) return { ok: false, reason: 'failed', message: MESSAGES.failed } as const;
    return { ok: true } as const;
  });
}
