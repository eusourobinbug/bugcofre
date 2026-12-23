// Testa o código real de galleryScan.ts + scanState.ts + scanRunner.ts: a análise continua
// com a tela bloqueada (cofre trancado), retoma depois do app ser encerrado, e analisa
// vídeos por amostragem de quadros. Galeria, detector e serviço Android são falsos.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { AESEncryptionKey, AESKeySize } from 'expo-crypto';

import { __permissions, __setGallery } from './mocks/expo-media-library';
import { __calls, __videoFrames } from './mocks/nsfw';
import { __headless } from './mocks/react-native';
import { __service } from './mocks/scan-service';
import { __dir } from './mocks/scan-storage';
import { requestGalleryAccess, scanGallery, type ScanHit } from '../src/services/galleryScan';
import { frameTimes } from '../src/services/nsfw';
import { getRunnerState, registerScanTask, startMove, startScan, subscribeRunner } from '../src/services/scanRunner';
import { clearCheckpoint, hasScanKey, loadCheckpoint, releaseScanKey } from '../src/services/scanState';
import { isUnlocked, lockSession, startSession } from '../src/services/session';

const results: string[] = [];
const ok = (name: string) => results.push(`ok   ${name}`);

const N = 150; // 3 páginas de 60 (a última incompleta)
const expected = Array.from({ length: N }, (_, i) => i).filter((i) => i % 7 === 0).map((i) => `a${i}`);
const noop = () => undefined;
const stateFile = () => path.join(__dir, 'scan-state.bin');

async function main() {
  __setGallery(N);
  const keyBytes = await (await AESEncryptionKey.generate(AESKeySize.AES256)).bytes();
  const unlock = async () => startSession(await AESEncryptionKey.import(keyBytes));
  registerScanTask();

  // 1. A tela bloqueia na 85ª foto: o cofre tranca, mas a análise vai até o fim.
  await unlock();
  let lockedAt = -1;
  const unsub = subscribeRunner((s) => {
    if (s.progress?.scanned === 85 && isUnlocked()) {
      lockedAt = 85;
      lockSession();
    }
  });
  const run = startScan('moderado', 'photos', null);
  const task = __headless.AfterHoursScan()(); // a tarefa do serviço Android
  await run;
  let taskDone = false;
  await task.then(() => (taskDone = true));
  unsub();
  const rs = getRunnerState();
  assert.equal(lockedAt, 85);
  assert.equal(isUnlocked(), false, 'cofre continuou trancado');
  assert.equal(rs.summary?.stopped, 'done');
  assert.equal(rs.summary?.scanned, N);
  assert.deepEqual(rs.hits.map((h) => h.assetId).sort(), [...expected].sort());
  assert.equal(__calls.length, N, 'cada foto analisada uma vez');
  ok(`com o cofre trancado na foto 85, a análise foi até ${N} e achou as ${expected.length} suspeitas`);

  assert.equal(__service.calls[0].startsWith('start:'), true);
  assert.equal(__service.calls[__service.calls.length - 1], 'stop');
  assert.equal(__service.running, false);
  assert.ok(taskDone, 'tarefa headless terminou junto com a análise');
  assert.equal(hasScanKey(), false, 'chave da análise saiu da memória ao terminar trancado');
  ok('serviço em segundo plano liga no início e desliga no fim; a chave da análise sai da memória');

  const raw = fs.readFileSync(stateFile(), 'utf8');
  assert.ok(!raw.includes('IMG_') && !raw.includes('galeria') && !raw.includes('a14'), 'ponto de retomada em claro');
  assert.equal(await loadCheckpoint(), null, 'trancado e sem análise: não lê');
  await unlock();
  const done = await loadCheckpoint();
  assert.equal(done!.phase, 'done');
  assert.equal(done!.hits.length, expected.length);
  ok('resultado fica cifrado; só aparece depois de destrancar');

  // 2. O sistema encerra o app no meio (foto 85): ao abrir de novo, continua do ponto salvo.
  clearCheckpoint();
  __calls.length = 0;
  const firstHits: ScanHit[] = [];
  await assert.rejects(
    scanGallery('moderado', 'photos', {
      onProgress: (p) => {
        if (p.scanned === 85) throw new Error('processo encerrado');
      },
      onHit: (h) => firstHits.push(h),
      shouldStop: () => false,
    }),
  );
  releaseScanKey(); // memória perdida com o processo
  lockSession();
  await unlock();
  const cp = await loadCheckpoint();
  assert.ok(cp, 'ponto de retomada existe');
  assert.equal(cp!.phase, 'running');
  assert.ok(cp!.scanned >= 75 && cp!.scanned <= 85, `posição salva: ${cp!.scanned}`);
  assert.deepEqual(
    cp!.hits.map((h) => h.assetId),
    firstHits.map((h) => h.assetId).filter((id) => Number(id.slice(1)) < cp!.scanned),
  );
  __calls.length = 0;
  const allHits = new Map<string, ScanHit>();
  cp!.hits.forEach((h) => allHits.set(h.assetId, h));
  const second = await scanGallery('moderado', 'photos', { onProgress: noop, onHit: (h) => allHits.set(h.assetId, h), shouldStop: () => false }, cp);
  assert.equal(second.stopped, 'done');
  assert.equal(__calls.length, N - cp!.scanned, 'não recomeçou do início');
  assert.equal(__calls[0], `file:///galeria/${cp!.scanned}.jpg`, 'continuou da foto seguinte ao ponto salvo');
  assert.deepEqual([...allHits.keys()].sort(), [...expected].sort());
  assert.equal((await loadCheckpoint())!.hits.length, expected.length, 'sem suspeitas duplicadas');
  ok(`app encerrado na foto 85: continuou da ${cp!.scanned + 1}, sem recomeçar e sem duplicar`);

  // 3. Pausar pelo botão grava a posição exata.
  clearCheckpoint();
  __calls.length = 0;
  const paused = await scanGallery('moderado', 'photos', { onProgress: noop, onHit: noop, shouldStop: () => __calls.length >= 33 });
  assert.equal(paused.stopped, 'cancelled');
  const pcp = await loadCheckpoint();
  assert.equal(pcp!.phase, 'paused');
  assert.equal(pcp!.scanned, 33);
  __calls.length = 0;
  await scanGallery('moderado', 'photos', { onProgress: noop, onHit: noop, shouldStop: () => false }, pcp);
  assert.equal(__calls[0], 'file:///galeria/33.jpg');
  assert.equal(__calls.length, N - 33);
  ok('pausar e continuar retoma exatamente no item seguinte');

  // 4. Vídeos: só vídeos, quadros espalhados pela duração, para no primeiro quadro suspeito.
  __setGallery(30, 6);
  clearCheckpoint();
  __calls.length = 0;
  __videoFrames.length = 0;
  assert.equal(await requestGalleryAccess('videos'), 'all');
  assert.deepEqual(__permissions[__permissions.length - 1], ['video']);
  const vHits: ScanHit[] = [];
  const v = await scanGallery('moderado', 'videos', { onProgress: noop, onHit: (h) => vHits.push(h), shouldStop: () => false });
  assert.equal(v.total, 6);
  assert.ok(__calls.every((u) => u.endsWith('.mp4')), 'só vídeos');
  assert.deepEqual(vHits.map((h) => h.assetId), ['v0', 'v2', 'v4']);
  assert.ok(vHits.every((h) => h.kind === 'video' && h.duration > 0));
  const v1 = __videoFrames.find((f) => f.uri.endsWith('v1.mp4'))!;
  const v2 = __videoFrames.find((f) => f.uri.endsWith('v2.mp4'))!;
  assert.equal(v1.classified, v1.times.length, 'vídeo limpo: todos os quadros examinados');
  assert.ok(v2.classified < v2.times.length, 'vídeo suspeito: para no quadro suspeito');
  ok('vídeos: 6 analisados por quadros, 3 suspeitos achados (o suspeito só num quadro do meio)');

  assert.deepEqual(frameTimes(20), [2.5, 7.5, 12.5, 17.5]);
  assert.equal(frameTimes(120).length, 8);
  assert.equal(frameTimes(3600).length, 12);
  assert.ok(frameTimes(3600).every((t) => t > 0 && t < 3600));
  assert.deepEqual(frameTimes(0), [0]);
  ok('amostragem: 4 quadros (<30 s), 8 (<5 min), 12 (mais longos), dentro da duração');

  clearCheckpoint();
  __calls.length = 0;
  const allMedia: ScanHit[] = [];
  const a = await scanGallery('moderado', 'all', { onProgress: noop, onHit: (h) => allMedia.push(h), shouldStop: () => false });
  assert.equal(a.total, 36);
  assert.equal(a.scanned, 36);
  assert.deepEqual(allMedia.map((h) => h.assetId).sort(), ['a0', 'a14', 'a21', 'a28', 'a7', 'v0', 'v2', 'v4']);
  assert.equal((await loadCheckpoint())!.media, 'all');
  ok('fotos e vídeos juntos: 36 itens, 8 suspeitos');

  // 5. Mover para o cofre roda fora da tela: estado "movendo", depois resultado e lista atualizada.
  const states: boolean[] = [];
  const unsubMove = subscribeRunner((s) => states.push(s.move.moving));
  const seqBefore = getRunnerState().move.seq;
  const chosen = allMedia.slice(0, 2);
  await startMove(chosen, allMedia);
  unsubMove();
  const after = getRunnerState();
  assert.ok(states.includes(true), 'entrou em "movendo"');
  assert.equal(after.move.moving, false);
  assert.equal(after.move.seq, seqBefore + 1);
  assert.ok(after.move.result, 'resultado disponível para a galeria');
  assert.deepEqual(after.hits.map((h) => h.assetId), allMedia.slice(2).map((h) => h.assetId));
  assert.deepEqual((await loadCheckpoint())!.hits.map((h) => h.assetId), allMedia.slice(2).map((h) => h.assetId));
  ok('mover para o cofre roda sem a tela do detector e avisa o resultado');

  // 6. Trancado sem análise rodando: nada é lido; ponto de outro cofre é descartado.
  lockSession();
  assert.equal(hasScanKey(), false, 'trancar sem análise tira a chave da memória');
  assert.equal(await loadCheckpoint(), null, 'trancado não lê');
  startSession(await AESEncryptionKey.generate(AESKeySize.AES256));
  assert.equal(await loadCheckpoint(), null, 'chave de outro cofre não abre');
  assert.equal(fs.existsSync(stateFile()), false, 'arquivo ilegível é descartado');
  ok('trancado não lê; ponto de outro cofre é descartado');

  fs.rmSync(__dir, { recursive: true, force: true });
  console.log(results.join('\n'));
  console.log(`\n${results.length} verificações passaram.`);
}

main().catch((e) => {
  console.error(results.join('\n'));
  console.error('\nFALHOU:', e);
  fs.rmSync(__dir, { recursive: true, force: true });
  process.exit(1);
});
