// Testa o código real de exportItems.ts: conferir originais na galeria e apagá-los,
// devolver à galeria e compartilhar. Cofre, galeria e folha de compartilhamento são falsos.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

import { AESEncryptionKey, AESKeySize } from 'expo-crypto';

import { __assetFiles, __created, __deleted, __systemDelete } from './mocks/expo-media-library';
import { __tools } from './mocks/media-tools';
import { __decryptFail, __items, __root, __shared, shareDir } from './mocks/export-mocks';
import { deleteOriginals, findOriginalsInGallery, restoreToGallery, shareItems } from '../src/services/exportItems';
import { describeGalleryDelete } from '../src/services/galleryDelete';
import { lockSession, startSession } from '../src/services/session';

const results: string[] = [];
const ok = (name: string) => results.push(`ok   ${name}`);
const noop = () => undefined;

function galleryFile(name: string, content: string) {
  const p = path.join(__root, 'galeria', name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return pathToFileURL(p).href;
}

async function main() {
  startSession(await AESEncryptionKey.generate(AESKeySize.AES256));

  // Cofre: A e E com original idêntico; B com original editado; C cujo original já foi
  // apagado; D importado sem identificador; E com cópia que não abre inteira.
  const item = (content: string, sourceAssetId: string | null, verifyOk = true) => ({
    content,
    sourceAssetId,
    verifyOk,
    ext: 'jpg',
    mime: 'image/jpeg',
  });
  __items.set('A', item('foto-a', 'g1'));
  __items.set('B', item('foto-b', 'g2'));
  __items.set('C', item('foto-c', 'g3'));
  __items.set('D', item('foto-d', null));
  __items.set('E', item('foto-e', 'g5', false));
  __items.set('F', item('foto-f', 'g6'));
  __assetFiles.set('g1', galleryFile('1.jpg', 'foto-a'));
  __assetFiles.set('g2', galleryFile('2.jpg', 'foto-b-editada'));
  __assetFiles.set('g5', galleryFile('5.jpg', 'foto-e'));
  __assetFiles.set('g6', galleryFile('6.jpg', 'foto-f'));

  // 1. Conferir: só oferece apagar o que é idêntico e cuja cópia abre inteira.
  const check = await findOriginalsInGallery(['A', 'B', 'C', 'D', 'E', 'F'], noop);
  assert.deepEqual(check.found.map((f) => f.id), ['A', 'F']);
  assert.deepEqual(check.found.map((f) => f.assetId), ['g1', 'g6']);
  assert.equal(check.different, 2, 'B (editado) e E (cópia ruim) não entram');
  assert.equal(check.unknown, 1, 'D sem identificador');
  assert.equal(__deleted.length, 0, 'conferir não apaga nada');
  ok('conferir acha só os originais idênticos a cópias íntegras (2 de 6); não apaga nada');

  // 2. Apagar sem a permissão especial: diálogo do sistema; o resultado é conferido na galeria.
  const ids = check.found.map((f) => f.assetId);
  __systemDelete.mode = 'lies'; // o sistema responde "apagado" mas os arquivos continuam
  let del = await deleteOriginals(ids);
  assert.deepEqual(__deleted, [['g1', 'g6']], 'um único pedido, só com os achados');
  assert.equal(del.deleted, 0);
  assert.equal(del.remaining, 2, 'não acredita na resposta: confere que continuam lá');
  assert.match(describeGalleryDelete(del), /continuam na galeria.*Ative "Acesso total à galeria"/);
  ok('sem permissão especial: se o sistema diz que apagou mas não apagou, o app percebe e sugere ativar a permissão');

  __systemDelete.mode = 'refuses';
  del = await deleteOriginals(ids);
  assert.equal(del.cancelled, true);
  assert.equal(del.remaining, 2);
  assert.match(describeGalleryDelete(del), /cancelada/);
  ok('diálogo do sistema recusado: nada apagado, mensagem diz que foi cancelado');

  // 3. Com "Acesso total à galeria": apaga direto, sem diálogo, e confere.
  __tools.status = 'granted';
  const dialogsBefore = __deleted.length;
  del = await deleteOriginals(ids);
  assert.equal(del.deleted, 2);
  assert.equal(del.remaining, 0);
  assert.equal(__tools.directCalls, 1);
  assert.equal(__deleted.length, dialogsBefore, 'sem diálogo do sistema');
  assert.ok(!__assetFiles.has('g1') && !__assetFiles.has('g6'));
  assert.ok(__assetFiles.has('g2') && __assetFiles.has('g5'), 'só os pedidos foram apagados');
  assert.equal((await deleteOriginals([])).deleted, 0);
  assert.equal(__tools.directCalls, 1, 'lista vazia não apaga nada');
  ok('com "Acesso total à galeria": apaga direto só os achados (2), sem diálogo, e confere');

  // 4. Devolver à galeria: cópia decifrada vai para a galeria e o temporário some.
  __decryptFail.add('C');
  const r = await restoreToGallery(['A', 'C', 'B'], noop);
  assert.deepEqual(r.restored, ['A', 'B']);
  assert.equal(r.failed, 1);
  assert.deepEqual(__created.map((c) => c.content), ['foto-a', 'foto-b']);
  const leftovers = fs.existsSync(path.join(__root, 'playback')) ? fs.readdirSync(path.join(__root, 'playback')) : [];
  assert.deepEqual(leftovers, [], 'nenhuma cópia decifrada fica no cache');
  assert.ok(__items.has('A') && __items.has('B'), 'devolver não tira do cofre');
  ok('devolver: conteúdo certo na galeria, falha contada, sem sobras no cache, itens continuam no cofre');

  // 5. Compartilhar: uma folha por item, com o tipo certo; cópias apagadas ao trancar.
  const shared = await shareItems(['A', 'F'], noop);
  assert.equal(shared, 2);
  assert.deepEqual(__shared.map((s) => s.mimeType), ['image/jpeg', 'image/jpeg']);
  assert.ok(__shared.every((s) => s.existed), 'arquivo existe quando a folha abre');
  assert.equal(fs.readdirSync(shareDir().path).length, 2);
  lockSession();
  assert.equal(fs.existsSync(shareDir().path), false, 'trancar apaga as cópias compartilhadas');
  ok('compartilhar: uma folha por item com o tipo certo; trancar apaga as cópias temporárias');

  // 6. Cofre trancado: nada é exportado.
  const locked = await restoreToGallery(['A'], noop);
  assert.equal(locked.aborted, true);
  assert.equal(__created.length, 2, 'nada novo na galeria');
  ok('com o cofre trancado, nada é devolvido');

  fs.rmSync(__root, { recursive: true, force: true });
  console.log(results.join('\n'));
  console.log(`\n${results.length} verificações passaram.`);
}

main().catch((e) => {
  console.error(results.join('\n'));
  console.error('\nFALHOU:', e);
  fs.rmSync(__root, { recursive: true, force: true });
  process.exit(1);
});
