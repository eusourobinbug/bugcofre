// Detector falso: a foto "/galeria/N.jpg" é explícita quando N é múltiplo de 7; o vídeo
// "/galeria/vN.mp4" é explícito quando N é par (só num quadro do meio, para testar a amostragem).
import { frameTimes as realFrameTimes } from '../../src/services/nsfw';
import { toProbabilities, type NsfwProbabilities } from '../../src/services/sensitivity';

export const __calls: string[] = [];
export const __videoFrames: { uri: string; times: number[]; classified: number }[] = [];
export let __released = 0;

const SAFE = () => toProbabilities([0, 0, 0.95, 0.02, 0.03]);
const NSFW = () => toProbabilities([0, 0, 0.05, 0.9, 0.05]);

export async function getModel() {
  return {};
}

export async function classifyImage(uri: string) {
  __calls.push(uri);
  const n = Number(uri.match(/(\d+)\.jpg$/)?.[1]);
  return n % 7 === 0 ? NSFW() : SAFE();
}

export async function classifyVideo(
  uri: string,
  durationSec: number,
  score: (p: NsfwProbabilities) => number,
  isHit: (p: NsfwProbabilities) => boolean,
) {
  __calls.push(uri);
  const n = Number(uri.match(/v(\d+)\.mp4$/)?.[1]);
  const times = realFrameTimes(durationSec);
  const rec = { uri, times, classified: 0 };
  __videoFrames.push(rec);
  let worst: NsfwProbabilities | null = null;
  for (let i = 0; i < times.length; i++) {
    rec.classified++;
    const p = n % 2 === 0 && i === Math.floor(times.length / 2) ? NSFW() : SAFE();
    if (!worst || score(p) > score(worst)) worst = p;
    if (isHit(p)) break;
  }
  return worst!;
}

export function releaseVideoFrames() {
  __released++;
}
