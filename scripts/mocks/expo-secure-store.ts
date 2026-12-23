// Substituto de expo-secure-store em memória, para testes em Node.
export type SecureStoreOptions = { keychainService?: string; [k: string]: unknown };

export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'WHEN_UNLOCKED_THIS_DEVICE_ONLY';
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = 'WHEN_PASSCODE_SET_THIS_DEVICE_ONLY';

export const __store = new Map<string, string>();
const k = (key: string, o?: SecureStoreOptions) => `${o?.keychainService ?? 'default'}:${key}`;

export async function getItemAsync(key: string, o?: SecureStoreOptions) {
  return __store.get(k(key, o)) ?? null;
}
export async function setItemAsync(key: string, value: string, o?: SecureStoreOptions) {
  if (typeof value !== 'string') throw new TypeError('SecureStore só guarda strings');
  __store.set(k(key, o), value);
}
export async function deleteItemAsync(key: string, o?: SecureStoreOptions) {
  __store.delete(k(key, o));
}
