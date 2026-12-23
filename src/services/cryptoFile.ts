import { AESEncryptionKey, AESKeySize, CryptoDigestAlgorithm, digest, getRandomBytes } from 'expo-crypto';
import type { File, FileHandle } from 'expo-file-system';

import { openBytes, openToBase64, sealBytes } from './aead';
import {
  concatBytes,
  equalBytes,
  fromBase64,
  fromUtf8,
  nextTick,
  readU32be,
  readU64be,
  toHex,
  u32be,
  u64be,
  utf8,
  wipe,
} from './bytes';
import { releaseNative } from './session';

/*
 * Formato de contêiner AHV, versão 1 (um arquivo por item).
 *
 * Criptografia: AES-256-GCM nativo (expo-crypto → CryptoKit no iOS, javax.crypto no
 * Android). Cada item tem sua própria chave de arquivo (FK) aleatória de 256 bits,
 * embrulhada pela chave-mestra (MK). Cada bloco usa nonce aleatório de 96 bits
 * gerado pela plataforma e tag de 128 bits.
 *
 *   [0..4)    "AHV1"
 *   [4]       versão do formato (1)
 *   [5..8)    reservado (zeros)
 *   [8..24)   fileId aleatório (16 bytes)
 *   [24..84)  FK embrulhada: nonce(12) | ct(32) | tag(16), AAD = header24 | "fk"
 *   blocos    repetidos: u32 len | nonce | ct | tag
 *             AAD = header24 | "chunk" | u32 índice | u8 último(1/0)
 *   meta      u32 len | nonce | ct | tag, AAD = header24 | "meta"   (JSON cifrado)
 *   miniatura u32 len | nonce | ct | tag, AAD = header24 | "thumb"  (len 0 = sem miniatura)
 *   trailer   u64 offset da meta | u32 reservado | "AHVE"
 *
 * O índice e a marca de "último bloco" no AAD impedem reordenar, duplicar ou truncar
 * blocos sem que a autenticação falhe. A meta (autenticada) também guarda a contagem
 * de blocos, o tamanho e a impressão digital do conteúdo em claro.
 *
 * Em claro ficam apenas: a versão, o fileId aleatório, o tamanho aproximado do
 * arquivo e o tamanho dos blocos. Nome original, tipo, dimensões, datas, miniatura e
 * identificador da galeria ficam dentro da meta cifrada.
 */

export const FORMAT_VERSION = 1;
/** Múltiplo de 3: os blocos em base64 podem ser concatenados sem padding no meio. */
export const CHUNK_SIZE = 768 * 1024;
const MAGIC = utf8('AHV1');
const TRAILER_MAGIC = utf8('AHVE');
const HEADER_FIXED = 24;
const WRAPPED_KEY_SIZE = 12 + 32 + 16;
const HEADER_SIZE = HEADER_FIXED + WRAPPED_KEY_SIZE;
const TRAILER_SIZE = 16;
const GCM_OVERHEAD = 12 + 16;
const MAX_META_SIZE = 64 * 1024;
const MAX_THUMB_SIZE = 4 * 1024 * 1024;

export type MediaKind = 'image' | 'video';

export type ItemMeta = {
  v: 1;
  kind: MediaKind;
  mime: string;
  ext: string;
  size: number;
  width: number;
  height: number;
  durationMs: number | null;
  importedAt: number;
  chunkSize: number;
  chunkCount: number;
  /** SHA-256 da lista de SHA-256 dos blocos em claro (ver fingerprint abaixo). */
  fingerprint: string;
  /** ID do asset na galeria do sistema, usado apenas para remover o original a pedido. */
  sourceAssetId: string | null;
  hasThumb: boolean;
};

export class CorruptContainerError extends Error {
  constructor(reason: string) {
    super(`Contêiner inválido: ${reason}`);
    this.name = 'CorruptContainerError';
  }
}

export class OperationAbortedError extends Error {
  constructor() {
    super('Operação interrompida porque o cofre foi trancado.');
    this.name = 'OperationAbortedError';
  }
}

const label = (s: string) => utf8(s);

function chunkAad(header: Uint8Array, index: number, last: boolean): Uint8Array {
  return concatBytes(header, label('chunk'), u32be(index), new Uint8Array([last ? 1 : 0]));
}

// Toda chamada ao AES nativo passa por ./aead (bytes compactos, saída com tamanho exato).
function seal(plain: Uint8Array | string, key: AESEncryptionKey, aad: Uint8Array) {
  return sealBytes(typeof plain === 'string' ? fromBase64(plain) : plain, key, aad);
}

const open = openBytes;
const openBase64 = openToBase64;

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, data as Uint8Array<ArrayBuffer>));
}

/** Impressão digital do conteúdo: SHA-256("AHFP1" | u32 tamanho do bloco | SHA-256 de cada bloco). */
async function finishFingerprint(chunkDigests: Uint8Array[]): Promise<string> {
  return toHex(await sha256(concatBytes(label('AHFP1'), u32be(CHUNK_SIZE), ...chunkDigests)));
}

function readExact(h: FileHandle, length: number): Uint8Array {
  const b = h.readBytes(length);
  if (b.length !== length) throw new CorruptContainerError('leitura curta');
  return b;
}

type Progress = (fraction: number) => void;
type AbortCheck = () => boolean;

// --- Escrita -------------------------------------------------------------------

export type EncryptParams = {
  source: File;
  dest: File;
  masterKey: AESEncryptionKey;
  meta: Omit<ItemMeta, 'v' | 'size' | 'chunkSize' | 'chunkCount' | 'fingerprint' | 'hasThumb'>;
  thumbBase64: string | null;
  onProgress?: Progress;
  shouldAbort: AbortCheck;
};

export async function encryptToContainer(p: EncryptParams): Promise<ItemMeta> {
  const fileId = getRandomBytes(16);
  const header = concatBytes(MAGIC, new Uint8Array([FORMAT_VERSION, 0, 0, 0]), fileId);

  const fk = await AESEncryptionKey.generate(AESKeySize.AES256);
  let input: FileHandle | null = null;
  let output: FileHandle | null = null;
  try {
    const fkBytes = await fk.bytes();
    let wrapped: Uint8Array;
    try {
      wrapped = await seal(fkBytes, p.masterKey, concatBytes(header, label('fk')));
    } finally {
      wipe(fkBytes);
    }
    if (wrapped.length !== WRAPPED_KEY_SIZE) throw new Error('tamanho inesperado da chave embrulhada');

    input = p.source.open();
    const total = input.size ?? p.source.size;
    if (!total || total <= 0) throw new CorruptContainerError('arquivo de origem vazio');

    p.dest.create({ overwrite: true });
    output = p.dest.open();
    output.writeBytes(header);
    output.writeBytes(wrapped);
    let written = HEADER_SIZE;

    const digests: Uint8Array[] = [];
    let read = 0;
    let index = 0;
    while (read < total) {
      if (p.shouldAbort()) throw new OperationAbortedError();
      const n = Math.min(CHUNK_SIZE, total - read);
      const plain = readExact(input, n);
      read += n;
      const last = read >= total;
      digests.push(await sha256(plain));
      const sealed = await seal(plain, fk, chunkAad(header, index, last));
      wipe(plain);
      output.writeBytes(u32be(sealed.length));
      output.writeBytes(sealed);
      written += 4 + sealed.length;
      index += 1;
      p.onProgress?.(read / total);
      await nextTick();
    }

    const meta: ItemMeta = {
      ...p.meta,
      v: 1,
      size: total,
      chunkSize: CHUNK_SIZE,
      chunkCount: index,
      fingerprint: await finishFingerprint(digests),
      hasThumb: !!p.thumbBase64,
    };

    const metaOffset = written;
    const metaSealed = await seal(utf8(JSON.stringify(meta)), fk, concatBytes(header, label('meta')));
    output.writeBytes(u32be(metaSealed.length));
    output.writeBytes(metaSealed);

    if (p.thumbBase64) {
      const thumbSealed = await seal(p.thumbBase64, fk, concatBytes(header, label('thumb')));
      output.writeBytes(u32be(thumbSealed.length));
      output.writeBytes(thumbSealed);
    } else {
      output.writeBytes(u32be(0));
    }

    output.writeBytes(concatBytes(u64be(metaOffset), u32be(0), TRAILER_MAGIC));
    return meta;
  } finally {
    input?.close();
    output?.close();
    releaseNative(fk);
  }
}

// --- Leitura -------------------------------------------------------------------

export type Container = {
  file: File;
  header: Uint8Array;
  fileKey: AESEncryptionKey;
  meta: ItemMeta;
  metaOffset: number;
  thumbOffset: number;
};

function validateMeta(m: unknown): ItemMeta {
  const meta = m as ItemMeta;
  const ok =
    meta &&
    meta.v === 1 &&
    (meta.kind === 'image' || meta.kind === 'video') &&
    typeof meta.mime === 'string' &&
    typeof meta.ext === 'string' &&
    Number.isSafeInteger(meta.size) &&
    meta.size > 0 &&
    meta.chunkSize === CHUNK_SIZE &&
    meta.chunkCount === Math.ceil(meta.size / CHUNK_SIZE) &&
    typeof meta.fingerprint === 'string' &&
    typeof meta.hasThumb === 'boolean';
  if (!ok) throw new CorruptContainerError('metadados inválidos');
  return meta;
}

export async function openContainer(file: File, masterKey: AESEncryptionKey): Promise<Container> {
  let h: FileHandle | null = null;
  let fileKey: AESEncryptionKey | null = null;
  try {
    h = file.open();
    const size = h.size ?? 0;
    if (size < HEADER_SIZE + TRAILER_SIZE + 8) throw new CorruptContainerError('arquivo curto');

    const headerAll = readExact(h, HEADER_SIZE);
    const header = headerAll.slice(0, HEADER_FIXED);
    if (!equalBytes(header.slice(0, 4), MAGIC)) throw new CorruptContainerError('assinatura');
    if (header[4] !== FORMAT_VERSION) throw new CorruptContainerError('versão não suportada');

    h.offset = size - TRAILER_SIZE;
    const trailer = readExact(h, TRAILER_SIZE);
    if (!equalBytes(trailer.slice(12, 16), TRAILER_MAGIC)) throw new CorruptContainerError('trailer');
    const metaOffset = readU64be(trailer, 0);
    if (metaOffset < HEADER_SIZE || metaOffset > size - TRAILER_SIZE - 8) {
      throw new CorruptContainerError('offset da meta');
    }

    const fkBytes = (await open(
      headerAll.slice(HEADER_FIXED),
      masterKey,
      concatBytes(header, label('fk')),
    )) as Uint8Array;
    try {
      fileKey = await AESEncryptionKey.import(fkBytes);
    } finally {
      wipe(fkBytes);
    }

    h.offset = metaOffset;
    const metaLen = readU32be(readExact(h, 4));
    if (metaLen < GCM_OVERHEAD || metaLen > MAX_META_SIZE) throw new CorruptContainerError('tamanho da meta');
    const metaPlain = (await open(readExact(h, metaLen), fileKey, concatBytes(header, label('meta')))) as Uint8Array;
    const meta = validateMeta(JSON.parse(fromUtf8(metaPlain)));

    return { file, header, fileKey, meta, metaOffset, thumbOffset: metaOffset + 4 + metaLen };
  } catch (e) {
    releaseNative(fileKey);
    if (e instanceof CorruptContainerError) throw e;
    // Falha de autenticação GCM, JSON inválido etc.
    throw new CorruptContainerError('falha de autenticação ou leitura');
  } finally {
    h?.close();
  }
}

export function closeContainer(c: Container): void {
  releaseNative(c.fileKey);
}

/** Miniatura JPEG em base64, ou null. */
export async function readThumbnail(c: Container): Promise<string | null> {
  if (!c.meta.hasThumb) return null;
  const h = c.file.open();
  try {
    h.offset = c.thumbOffset;
    const len = readU32be(readExact(h, 4));
    if (len === 0) return null;
    if (len < GCM_OVERHEAD || len > MAX_THUMB_SIZE) throw new CorruptContainerError('miniatura');
    return await openBase64(readExact(h, len), c.fileKey, concatBytes(c.header, label('thumb')));
  } finally {
    h.close();
  }
}

type ChunkVisitor<T> = (chunk: T, index: number) => void | Promise<void>;

async function forEachChunk<T extends Uint8Array | string>(
  c: Container,
  output: 'bytes' | 'base64',
  visit: ChunkVisitor<T>,
  onProgress?: Progress,
  shouldAbort?: AbortCheck,
): Promise<void> {
  const h = c.file.open();
  try {
    h.offset = HEADER_SIZE;
    let offset = HEADER_SIZE;
    for (let i = 0; i < c.meta.chunkCount; i++) {
      if (shouldAbort?.()) throw new OperationAbortedError();
      const len = readU32be(readExact(h, 4));
      if (len < GCM_OVERHEAD + 1 || len > CHUNK_SIZE + GCM_OVERHEAD) throw new CorruptContainerError('bloco');
      const sealed = readExact(h, len);
      offset += 4 + len;
      if (offset > c.metaOffset) throw new CorruptContainerError('bloco além da meta');
      const aad = chunkAad(c.header, i, i === c.meta.chunkCount - 1);
      let plain: Uint8Array | string;
      try {
        plain = output === 'base64' ? await openBase64(sealed, c.fileKey, aad) : ((await open(sealed, c.fileKey, aad)) as Uint8Array);
      } catch {
        throw new CorruptContainerError('autenticação de bloco');
      }
      await visit(plain as T, i);
      onProgress?.((i + 1) / c.meta.chunkCount);
      await nextTick();
    }
    if (offset !== c.metaOffset) throw new CorruptContainerError('blocos extras');
  } finally {
    h.close();
  }
}

/** Decifra e autentica todos os blocos e confere tamanho e impressão digital com a meta. */
export async function verifyContainer(c: Container, onProgress?: Progress, shouldAbort?: AbortCheck): Promise<boolean> {
  const digests: Uint8Array[] = [];
  let size = 0;
  try {
    await forEachChunk<Uint8Array>(
      c,
      'bytes',
      async (plain) => {
        size += plain.length;
        digests.push(await sha256(plain));
        wipe(plain);
      },
      onProgress,
      shouldAbort,
    );
  } catch (e) {
    if (e instanceof OperationAbortedError) throw e;
    return false;
  }
  return size === c.meta.size && (await finishFingerprint(digests)) === c.meta.fingerprint;
}

/** Conteúdo inteiro como base64 (fotos). Fica só na memória. */
export async function decryptToBase64(c: Container, shouldAbort?: AbortCheck): Promise<string> {
  const parts: string[] = [];
  await forEachChunk<string>(c, 'base64', (b64) => void parts.push(b64), undefined, shouldAbort);
  return parts.join('');
}

/** Decifra para um arquivo temporário (vídeo, que o player precisa ler do disco). */
export async function decryptToFile(c: Container, dest: File, onProgress?: Progress, shouldAbort?: AbortCheck): Promise<void> {
  dest.create({ overwrite: true });
  const out = dest.open();
  try {
    await forEachChunk<Uint8Array>(
      c,
      'bytes',
      (plain) => {
        out.writeBytes(plain);
        wipe(plain);
      },
      onProgress,
      shouldAbort,
    );
  } finally {
    out.close();
  }
}

/** Mesma impressão digital, calculada sobre um arquivo em claro (o original da galeria). */
export async function fingerprintPlainFile(file: File, shouldAbort?: AbortCheck): Promise<{ size: number; fingerprint: string }> {
  const h = file.open();
  try {
    const total = h.size ?? file.size;
    const digests: Uint8Array[] = [];
    let read = 0;
    while (read < total) {
      if (shouldAbort?.()) throw new OperationAbortedError();
      const n = Math.min(CHUNK_SIZE, total - read);
      const plain = readExact(h, n);
      read += n;
      digests.push(await sha256(plain));
      await nextTick();
    }
    return { size: total, fingerprint: await finishFingerprint(digests) };
  } finally {
    h.close();
  }
}
