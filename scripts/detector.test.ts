// Testa a lógica do detector automático (níveis, limites, pré-processamento).
// O modelo TFLite em si só roda no aparelho. Rodar com: npm test
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

import jpeg from 'jpeg-js';

import { INPUT_SIZE, rgbToInput } from '../src/services/nsfw';
import { LEVELS, NSFW_CLASSES, scoreFor, shouldBlock, toProbabilities } from '../src/services/sensitivity';

const results: string[] = [];
const ok = (name: string) => results.push(`ok   ${name}`);

// drawings, hentai, neutral, porn, sexy
const probs = (d: number, h: number, n: number, p: number, s: number) => toProbabilities([d, h, n, p, s]);

function main() {
  assert.deepEqual([...NSFW_CLASSES], ['drawings', 'hentai', 'neutral', 'porn', 'sexy']);
  const labels = fs.readFileSync(path.join('assets', 'models', 'NSFW_MODEL_LICENSE.txt'), 'utf8');
  assert.ok(labels.includes('drawings, hentai, neutral, porn, sexy'), 'ordem das classes documentada com o modelo');
  ok('ordem das 5 classes confere com o class_labels.txt do modelo');

  assert.equal(LEVELS.leve.threshold, 0.85);
  assert.equal(LEVELS.moderado.threshold, 0.6);
  assert.equal(LEVELS.rigido.threshold, 0.35);
  ok('limites: Leve 85%, Moderado 60%, Rígido 35%');

  const explicit = probs(0, 0.02, 0.03, 0.9, 0.05);
  const bikini = probs(0, 0, 0.3, 0.02, 0.68);
  const skin = probs(0, 0, 0.6, 0.05, 0.35);
  const neutral = probs(0.05, 0, 0.9, 0.01, 0.04);
  const drawingNsfw = probs(0.05, 0.88, 0.02, 0.0, 0.05);

  assert.equal(shouldBlock(explicit, 'leve'), true);
  assert.equal(shouldBlock(bikini, 'leve'), false, 'Leve não bloqueia biquíni/lingerie');
  assert.equal(shouldBlock(drawingNsfw, 'leve'), true, 'Leve bloqueia desenho explícito (hentai)');
  ok('Leve: só nudez explícita (porn + hentai > 85%)');

  assert.equal(shouldBlock(bikini, 'moderado'), true, 'Moderado bloqueia foto sensual');
  assert.equal(shouldBlock(skin, 'moderado'), false);
  assert.equal(shouldBlock(explicit, 'moderado'), true);
  ok('Moderado: inclui sensual (porn + hentai + sexy > 60%)');

  assert.equal(shouldBlock(skin, 'rigido'), true, 'Rígido bloqueia pele exposta (40%)');
  assert.equal(shouldBlock(neutral, 'rigido'), false, 'foto comum não é bloqueada nem no Rígido');
  ok('Rígido: qualquer pele muito exposta (> 35%); foto comum passa');

  assert.equal(shouldBlock(probs(0, 0, 0.15, 0.85, 0), 'leve'), false, 'exatamente no limite não bloqueia');
  assert.ok(Math.abs(scoreFor(bikini, 'moderado') - 0.7) < 1e-9);
  assert.equal(toProbabilities([NaN, 2, -1, 0.5, 0.5]).hentai, 1, 'valores fora de [0,1] são limitados');
  assert.throws(() => toProbabilities([0.5, 0.5]), /2 classes/);
  ok('limite é estrito, pontuação limitada a [0,1] e saída com tamanho errado é rejeitada');

  // Pré-processamento: JPEG 224x224 → RGB → float [0,1] NHWC.
  const w = INPUT_SIZE;
  const rgba = Buffer.alloc(w * w * 4);
  for (let i = 0; i < w * w; i++) {
    rgba[i * 4] = 255; // vermelho puro
    rgba[i * 4 + 1] = 0;
    rgba[i * 4 + 2] = 0;
    rgba[i * 4 + 3] = 255;
  }
  const encoded = jpeg.encode({ data: rgba, width: w, height: w }, 100);
  const decoded = jpeg.decode(new Uint8Array(encoded.data), { useTArray: true, formatAsRGBA: false });
  assert.equal(decoded.data.length, w * w * 3, 'decodificado em RGB, 3 bytes por pixel');
  const input = rgbToInput(decoded.data, decoded.width, decoded.height, 3);
  assert.equal(input.length, w * w * 3);
  assert.ok(input[0] > 0.95 && input[1] < 0.05 && input[2] < 0.05, `pixel 0 = ${input[0]},${input[1]},${input[2]}`);
  assert.ok(input.every((v) => v >= 0 && v <= 1));
  assert.throws(() => rgbToInput(new Uint8Array(10 * 10 * 3), 10, 10), /esperado 224/);
  ok('pré-processamento: JPEG → RGB 224x224 → float32 normalizado em [0,1]');

  const model = fs.statSync(path.join('assets', 'models', 'nsfw_mobilenet_v2_140_224.tflite'));
  assert.ok(model.size > 10_000_000, 'modelo presente');
  ok(`modelo TFLite empacotado (${(model.size / 1e6).toFixed(1)} MB)`);

  console.log(results.join('\n'));
  console.log(`\n${results.length} verificações passaram.`);
}

try {
  main();
} catch (e) {
  console.error(results.join('\n'));
  console.error('\nFALHOU:', e);
  process.exit(1);
}
