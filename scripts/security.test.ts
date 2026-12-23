// Testa o código real de src/services/security.ts (PIN, tentativas, chave de recuperação)
// com SecureStore em memória e o AES do WebCrypto, com as mesmas restrições de tipo do
// módulo nativo do Android. Rodar com: npm test
import assert from 'node:assert/strict';

import { AESSealedData } from 'expo-crypto';
import { __store } from './mocks/expo-secure-store'; // mesmo módulo que 'expo-secure-store' no bundle

import {
  RECOVERY_KEY_LENGTH,
  createVault,
  getRecoveryStatus,
  getVaultStatus,
  normalizeRecoveryKey,
  recoverWithKey,
  resetThrottle,
  rotateRecoveryKey,
  takePendingRecoveryKey,
  unlockWithPin,
  confirmRecoveryKeySaved,
} from '../src/services/security';
import { isUnlocked, lockSession } from '../src/services/session';

const results: string[] = [];
const ok = (name: string) => results.push(`ok   ${name}`);

async function main() {
  // Regressão do bug "PIN correto recusado": o nativo do Android não aceita string aqui.
  assert.throws(() => AESSealedData.fromCombined('AAAA' as unknown as Uint8Array), TypeError);
  ok('mock rejeita string em fromCombined, como o Android');

  await createVault('0427');
  assert.equal(isUnlocked(), true);
  const firstKey = takePendingRecoveryKey();
  assert.ok(firstKey && /^[0-9A-Z]{4}(-[0-9A-Z]{4}){3}$/.test(firstKey), `formato da chave: ${firstKey}`);
  assert.equal(takePendingRecoveryKey(), null, 'chave pendente é entregue uma única vez');
  assert.equal((await getVaultStatus()).state, 'locked');
  ok('criar cofre abre a sessão e gera chave XXXX-XXXX-XXXX-XXXX');

  // Nada guardado contém o PIN nem a chave de recuperação.
  const everything = [...__store.values()].join('\n');
  assert.ok(!everything.includes(firstKey!.replace(/-/g, '')), 'chave de recuperação gravada em claro');
  assert.ok(!/"0427"|:0427\b/.test(everything), 'PIN gravado em claro');
  ok('PIN e chave de recuperação não ficam gravados em claro');

  lockSession();
  assert.equal(isUnlocked(), false);
  assert.deepEqual(await unlockWithPin('0427'), { ok: true });
  assert.equal(isUnlocked(), true);
  ok('o mesmo PIN cadastrado abre o cofre');

  lockSession();
  const wrong = await unlockWithPin('1111');
  assert.equal(wrong.ok, false);
  assert.equal(!wrong.ok && wrong.reason, 'wrong-pin');
  assert.equal(isUnlocked(), false);
  assert.deepEqual(await unlockWithPin('0427'), { ok: true }, 'PIN certo depois de um errado');
  ok('PIN errado é recusado e o certo continua funcionando');

  lockSession();
  await assert.rejects(unlockWithPin('04 27'), /PIN inválido/);
  await assert.rejects(unlockWithPin('427'), /PIN inválido/);
  ok('PIN com formato inválido é rejeitado antes de contar tentativa');

  // Limite de tentativas: a 4ª falha consecutiva bloqueia por 30 s.
  for (let i = 0; i < 3; i++) await unlockWithPin('9999');
  const fourth = await unlockWithPin('9999');
  assert.ok(!fourth.ok && fourth.reason === 'wrong-pin' && fourth.retryAt > Date.now());
  const blocked = await unlockWithPin('0427');
  assert.ok(!blocked.ok && blocked.reason === 'throttled', 'durante a espera nem o PIN certo é testado');
  await resetThrottle();
  ok('tentativas erradas ativam a espera progressiva');

  // Recuperação.
  assert.equal(normalizeRecoveryKey(firstKey!.toLowerCase().replace(/-/g, ' ')), firstKey!.replace(/-/g, ''));
  assert.equal(normalizeRecoveryKey('abc'), null);
  assert.equal(normalizeRecoveryKey('U'.repeat(RECOVERY_KEY_LENGTH)), null, 'U não pertence ao alfabeto');
  ok('chave aceita minúsculas, espaços e hífens; formato inválido é recusado');

  const badKey = await recoverWithKey('0000-0000-0000-0000', '1234');
  assert.ok(!badKey.ok && badKey.reason === 'wrong-key');
  assert.equal(isUnlocked(), false);
  ok('chave de recuperação errada é recusada');

  const recovered = await recoverWithKey(firstKey!.toLowerCase(), '1234');
  assert.deepEqual(recovered, { ok: true });
  assert.equal(isUnlocked(), true);
  const secondKey = takePendingRecoveryKey();
  assert.ok(secondKey && secondKey !== firstKey, 'a chave usada é trocada por uma nova');
  ok('chave certa redefine o PIN, abre o cofre e gera chave nova');

  lockSession();
  const oldPin = await unlockWithPin('0427');
  assert.ok(!oldPin.ok && oldPin.reason === 'wrong-pin', 'PIN antigo não vale mais');
  assert.deepEqual(await unlockWithPin('1234'), { ok: true });
  ok('depois da recuperação só o PIN novo funciona');

  lockSession();
  const reused = await recoverWithKey(firstKey!, '5555');
  assert.ok(!reused.ok && reused.reason === 'wrong-key', 'chave já usada não vale mais');
  await resetThrottle();
  ok('chave de recuperação usada deixa de valer');

  assert.equal(await getRecoveryStatus(), 'unconfirmed');
  await confirmRecoveryKeySaved();
  assert.equal(await getRecoveryStatus(), 'ok');
  await unlockWithPin('1234');
  const thirdKey = await rotateRecoveryKey();
  assert.equal(await getRecoveryStatus(), 'unconfirmed');
  lockSession();
  assert.ok(!(await recoverWithKey(secondKey!, '7777')).ok, 'chave anterior invalidada ao gerar nova');
  await resetThrottle();
  assert.deepEqual(await recoverWithKey(thirdKey, '7777'), { ok: true });
  takePendingRecoveryKey();
  ok('gerar chave nova pela galeria invalida a anterior');

  console.log(results.join('\n'));
  console.log(`\n${results.length} verificações passaram.`);
}

main().catch((e) => {
  console.error(results.join('\n'));
  console.error('\nFALHOU:', e);
  process.exit(1);
});
