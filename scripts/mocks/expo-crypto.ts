// Substituto de expo-crypto para testes em Node: mesma API usada pelo app, apoiada no
// WebCrypto do Node (AES-256-GCM, SHA-256). Só para testes; o app usa o módulo nativo.
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;
type Bin = string | Uint8Array | ArrayBuffer;
// Tipos de BufferSource do Node e do DOM divergem; em runtime é o mesmo Uint8Array.
const bs = (u: Uint8Array): any => u;
const toBytes = (b: Bin): Uint8Array<ArrayBuffer> =>
  typeof b === 'string' ? new Uint8Array(Buffer.from(b, 'base64')) : b instanceof Uint8Array ? new Uint8Array(b) : new Uint8Array(b);

export enum AESKeySize {
  AES128 = 128,
  AES192 = 192,
  AES256 = 256,
}
export enum CryptoDigestAlgorithm {
  SHA256 = 'SHA-256',
}

export function getRandomBytes(n: number): Uint8Array {
  return webcrypto.getRandomValues(new Uint8Array(n));
}

export async function digest(alg: CryptoDigestAlgorithm, data: Uint8Array): Promise<ArrayBuffer> {
  return subtle.digest(alg, bs(data));
}

export class AESEncryptionKey {
  private constructor(private readonly raw: Uint8Array) {}
  static async generate(size: AESKeySize = AESKeySize.AES256) {
    return new AESEncryptionKey(getRandomBytes(size / 8));
  }
  static async import(bytes: Uint8Array) {
    if (![16, 24, 32].includes(bytes.length)) throw new Error('bad key size');
    return new AESEncryptionKey(new Uint8Array(bytes));
  }
  async bytes() {
    return new Uint8Array(this.raw);
  }
  async cryptoKey() {
    return subtle.importKey('raw', bs(this.raw), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }
  release() {
    this.raw.fill(0);
  }
}

export class AESSealedData {
  constructor(private readonly bytes: Uint8Array) {}
  static fromCombined(combined: Bin) {
    // Igual ao Android (AesCryptoModule.kt: `fromCombined { combined: ByteArray, ... }`):
    // o lado nativo só aceita Uint8Array. Uma string base64 falha com erro de tipo.
    if (!(combined instanceof Uint8Array)) {
      throw new TypeError('fromCombined: o nativo do Android só aceita Uint8Array');
    }
    return new AESSealedData(toBytes(combined));
  }
  iv() {
    return this.bytes.slice(0, 12);
  }
  body() {
    return this.bytes.slice(12);
  }
  async combined(encoding?: 'bytes' | 'base64'): Promise<any> {
    return encoding === 'base64' ? Buffer.from(this.bytes).toString('base64') : new Uint8Array(this.bytes);
  }
}

export async function aesEncryptAsync(plain: Bin, key: AESEncryptionKey, opts: { additionalData?: Bin } = {}) {
  const iv = getRandomBytes(12);
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv: bs(iv), additionalData: opts.additionalData ? toBytes(opts.additionalData) : undefined, tagLength: 128 },
    await key.cryptoKey(),
    toBytes(plain),
  );
  const out = new Uint8Array(12 + ct.byteLength);
  out.set(iv);
  out.set(new Uint8Array(ct), 12);
  return new AESSealedData(out);
}

export async function aesDecryptAsync(
  sealed: AESSealedData,
  key: AESEncryptionKey,
  opts: { additionalData?: Bin; output?: 'bytes' | 'base64' } = {},
): Promise<any> {
  const pt = new Uint8Array(
    await subtle.decrypt(
      { name: 'AES-GCM', iv: bs(sealed.iv()), additionalData: opts.additionalData ? toBytes(opts.additionalData) : undefined, tagLength: 128 },
      await key.cryptoKey(),
      bs(sealed.body()),
    ),
  );
  return opts.output === 'base64' ? Buffer.from(pt).toString('base64') : pt;
}
