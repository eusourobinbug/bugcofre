import { AESSealedData, aesDecryptAsync, aesEncryptAsync, type AESEncryptionKey } from 'expo-crypto';

import { fromBase64, toBase64, wipe } from './bytes';
import { releaseNative } from './session';

/*
 * Ponte única entre o app e o AES-256-GCM nativo do expo-crypto.
 *
 * Regras que o módulo nativo exige e que um mock em Node não exige:
 * - Android: `SealedData.fromCombined` só aceita Uint8Array. Uma string base64 gera erro
 *   de tipo no lado nativo. Era isso que fazia o PIN correto ser recusado: o erro caía no
 *   `catch` e virava "PIN errado".
 * - Uma "view" (subarray) é convertida pelo conversor JSI; para não depender de como ele
 *   trata byteOffset, todo buffer enviado ao nativo é uma cópia própria e compacta.
 * - O tamanho do texto claro em GCM é exatamente combined - IV(12) - tag(16). O resultado
 *   é cortado nesse tamanho, caso o provedor nativo devolva um buffer maior.
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;
export const SEAL_OVERHEAD = IV_BYTES + TAG_BYTES;

/** Cópia compacta (offset 0, sem bytes extras no ArrayBuffer). */
function own(b: Uint8Array): Uint8Array {
  return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b : new Uint8Array(b);
}

export async function sealBytes(plain: Uint8Array, key: AESEncryptionKey, aad: Uint8Array): Promise<Uint8Array> {
  const sealed = await aesEncryptAsync(own(plain), key, { additionalData: own(aad) });
  try {
    return await sealed.combined('bytes');
  } finally {
    releaseNative(sealed);
  }
}

/** Lança se a chave, o AAD ou os dados não conferirem (tag GCM inválida). */
export async function openBytes(combined: Uint8Array, key: AESEncryptionKey, aad: Uint8Array): Promise<Uint8Array> {
  if (combined.length < SEAL_OVERHEAD) throw new Error('Dado cifrado curto demais');
  const sealed = AESSealedData.fromCombined(own(combined));
  try {
    const out = await aesDecryptAsync(sealed, key, { additionalData: own(aad), output: 'bytes' });
    const expected = combined.length - SEAL_OVERHEAD;
    if (out.length === expected) return out;
    if (out.length < expected) throw new Error('Texto claro com tamanho inesperado');
    const exact = out.slice(0, expected);
    wipe(out);
    return exact;
  } finally {
    releaseNative(sealed);
  }
}

/** Versão base64 de openBytes para textos grandes (fotos), sem passar pelo JS byte a byte. */
export async function openToBase64(combined: Uint8Array, key: AESEncryptionKey, aad: Uint8Array): Promise<string> {
  if (combined.length < SEAL_OVERHEAD) throw new Error('Dado cifrado curto demais');
  const sealed = AESSealedData.fromCombined(own(combined));
  try {
    return await aesDecryptAsync(sealed, key, { additionalData: own(aad), output: 'base64' });
  } finally {
    releaseNative(sealed);
  }
}

// Formato texto, para guardar no SecureStore.
export async function sealToBase64(plain: Uint8Array, key: AESEncryptionKey, aad: Uint8Array): Promise<string> {
  return toBase64(await sealBytes(plain, key, aad));
}

export async function openFromBase64(b64: string, key: AESEncryptionKey, aad: Uint8Array): Promise<Uint8Array> {
  return openBytes(fromBase64(b64), key, aad);
}
