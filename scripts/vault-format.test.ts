// Testa o código real de src/services/cryptoFile.ts (formato AHV) em Node.
// Rodar com: npm run test:format
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { AESEncryptionKey, AESKeySize } from 'expo-crypto';
import { File } from 'expo-file-system';

import {
  CHUNK_SIZE,
  CorruptContainerError,
  closeContainer,
  decryptToBase64,
  decryptToFile,
  encryptToContainer,
  fingerprintPlainFile,
  openContainer,
  verifyContainer,
} from '../src/services/cryptoFile';
import { looksLikePlainMedia } from './mediaSignatures';

const fsPath = (f: File) => fileURLToPath(f.uri);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'afterhours-test-'));
const results: string[] = [];
const ok = (name: string) => results.push(`ok   ${name}`);

function fakeMedia(kind: 'jpeg' | 'mp4', size: number): Buffer {
  const b = Buffer.alloc(size);
  for (let i = 0; i < size; i++) b[i] = (i * 31 + (i >> 8)) & 0xff; // padrão determinístico, não aleatório
  if (kind === 'jpeg') {
    b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46], 0);
  } else {
    b.set([0, 0, 0, 0x20], 0);
    b.write('ftypisom', 4, 'ascii');
  }
  return b;
}

async function encrypt(name: string, data: Buffer, mk: AESEncryptionKey) {
  const src = path.join(dir, `${name}.src`);
  fs.writeFileSync(src, data);
  const dest = new File(path.join(dir, `${name}.ahv`));
  const meta = await encryptToContainer({
    source: new File(src),
    dest,
    masterKey: mk,
    meta: {
      kind: name.startsWith('video') ? 'video' : 'image',
      mime: name.startsWith('video') ? 'video/mp4' : 'image/jpeg',
      ext: name.startsWith('video') ? 'mp4' : 'jpg',
      width: 100,
      height: 100,
      durationMs: null,
      importedAt: Date.now(),
      sourceAssetId: 'asset-1',
    },
    thumbBase64: Buffer.from('thumb-bytes').toString('base64'),
    shouldAbort: () => false,
  });
  return { src, dest, meta };
}

async function main() {
  const mk = await AESEncryptionKey.generate(AESKeySize.AES256);
  const otherMk = await AESEncryptionKey.generate(AESKeySize.AES256);

  const cases = [
    { name: 'photo', data: fakeMedia('jpeg', 2 * CHUNK_SIZE + 12345) },
    { name: 'video', data: fakeMedia('mp4', 5 * CHUNK_SIZE) }, // múltiplo exato do bloco
    { name: 'photo-tiny', data: fakeMedia('jpeg', 64) },
  ];

  for (const c of cases) {
    const { src, dest, meta } = await encrypt(c.name, c.data, mk);
    const raw = fs.readFileSync(fsPath(dest));

    assert.equal(raw.subarray(0, 4).toString('ascii'), 'AHV1');
    assert.equal(looksLikePlainMedia(raw), null, 'cabeçalho não pode ser de mídia');
    assert.ok(looksLikePlainMedia(c.data), 'controle: o original é detectado como mídia');
    // Nenhuma janela de 32 bytes do conteúdo em claro aparece no arquivo cifrado.
    for (const at of [0, 4, 1000, Math.floor(c.data.length / 2), c.data.length - 32]) {
      if (at < 0 || at + 32 > c.data.length) continue;
      assert.equal(raw.indexOf(c.data.subarray(at, at + 32)), -1, `trecho em claro no offset ${at}`);
    }
    assert.equal(raw.indexOf(Buffer.from('image/jpeg')), -1, 'MIME não pode ficar em claro');
    assert.equal(raw.indexOf(Buffer.from('asset-1')), -1, 'ID da galeria não pode ficar em claro');
    ok(`${c.name}: arquivo começa com AHV1 e não contém mídia/metadados em claro`);

    const container = await openContainer(dest, mk);
    assert.equal(container.meta.size, c.data.length);
    assert.equal(container.meta.chunkCount, Math.ceil(c.data.length / CHUNK_SIZE));
    assert.equal(await verifyContainer(container), true);
    assert.equal(await decryptToBase64(container), c.data.toString('base64'));
    const out = new File(path.join(dir, `${c.name}.out`));
    await decryptToFile(container, out);
    assert.ok(fs.readFileSync(fsPath(out)).equals(c.data));
    const fp = await fingerprintPlainFile(new File(src));
    assert.equal(fp.fingerprint, meta.fingerprint);
    assert.equal(fp.size, meta.size);
    closeContainer(container);
    ok(`${c.name}: abre, verifica, decifra idêntico e impressão digital do original confere`);

    await assert.rejects(openContainer(dest, otherMk), CorruptContainerError);
    ok(`${c.name}: chave-mestra errada é rejeitada`);
  }

  // Adulteração de um byte no meio de um bloco: verificação falha.
  {
    const { dest } = await encrypt('tamper', fakeMedia('jpeg', 3 * CHUNK_SIZE), mk);
    const raw = fs.readFileSync(fsPath(dest));
    raw[84 + 4 + 500] ^= 0x01;
    fs.writeFileSync(fsPath(dest), raw);
    const c = await openContainer(dest, mk);
    assert.equal(await verifyContainer(c), false);
    await assert.rejects(decryptToBase64(c), CorruptContainerError);
    closeContainer(c);
    ok('bloco adulterado é detectado');
  }

  // Troca da ordem de dois blocos (mesmo tamanho): o AAD com índice detecta.
  {
    const { dest } = await encrypt('reorder', fakeMedia('jpeg', 3 * CHUNK_SIZE), mk);
    const raw = fs.readFileSync(fsPath(dest));
    const rec = 4 + 12 + CHUNK_SIZE + 16;
    const a = Buffer.from(raw.subarray(84, 84 + rec));
    const b = Buffer.from(raw.subarray(84 + rec, 84 + 2 * rec));
    b.copy(raw, 84);
    a.copy(raw, 84 + rec);
    fs.writeFileSync(fsPath(dest), raw);
    const c = await openContainer(dest, mk);
    assert.equal(await verifyContainer(c), false);
    closeContainer(c);
    ok('blocos reordenados são detectados');
  }

  // Arquivo truncado (importação interrompida): não abre.
  {
    const { dest } = await encrypt('truncated', fakeMedia('mp4', 2 * CHUNK_SIZE), mk);
    const raw = fs.readFileSync(fsPath(dest));
    fs.writeFileSync(fsPath(dest), raw.subarray(0, Math.floor(raw.length / 2)));
    await assert.rejects(openContainer(dest, mk), CorruptContainerError);
    ok('arquivo truncado é rejeitado');
  }

  // Abortar no meio (cofre trancado) lança erro; quem chama apaga o .part.
  {
    const src = path.join(dir, 'abort.src');
    fs.writeFileSync(src, fakeMedia('mp4', 4 * CHUNK_SIZE));
    let calls = 0;
    await assert.rejects(
      encryptToContainer({
        source: new File(src),
        dest: new File(path.join(dir, 'abort.part')),
        masterKey: mk,
        meta: { kind: 'video', mime: 'video/mp4', ext: 'mp4', width: 0, height: 0, durationMs: null, importedAt: 0, sourceAssetId: null },
        thumbBase64: null,
        shouldAbort: () => ++calls > 2,
      }),
      /trancado/,
    );
    ok('importação abortada ao trancar lança OperationAbortedError');
  }

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(results.join('\n'));
  console.log(`\n${results.length} verificações passaram.`);
}

main().catch((e) => {
  console.error(results.join('\n'));
  console.error('\nFALHOU:', e);
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(1);
});
