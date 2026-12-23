import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { createVideoPlayer, type VideoPlayer, type VideoThumbnail } from 'expo-video';
import jpeg from 'jpeg-js';
import { loadTensorflowModel, type TfliteModel } from 'react-native-fast-tflite';

import { fromBase64, wipe } from './bytes';
import { releaseNative } from './session';
import { toProbabilities, type NsfwProbabilities } from './sensitivity';

/*
 * Detector de nudez 100% no aparelho: GantMan nsfw_model (MobileNet v2, MIT), rodando
 * em TensorFlow Lite. Nenhuma imagem, pontuação ou metadado sai do aparelho.
 *
 * Pipeline: reduz a foto para 224x224 (sem manter proporção, como no treino do modelo),
 * decodifica o JPEG em JS para RGB, normaliza para [0,1] e roda o modelo. A miniatura
 * temporária de 224 px é apagada logo em seguida.
 */

export const INPUT_SIZE = 224;
let modelPromise: Promise<TfliteModel> | null = null;

async function loadModel(): Promise<TfliteModel> {
  // No build de release o asset vira um recurso Android sem URL; o expo-asset copia
  // para um arquivo local que o carregador do TFLite consegue ler.
  const asset = Asset.fromModule(require('../../assets/models/nsfw_mobilenet_v2_140_224.tflite'));
  await asset.downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  const model = await loadTensorflowModel({ url: uri }, []);
  const input = model.inputs[0];
  const output = model.outputs[0];
  const shapeOk =
    input?.dataType === 'float32' &&
    input.shape.join(',') === `1,${INPUT_SIZE},${INPUT_SIZE},3` &&
    output?.shape[output.shape.length - 1] === 5;
  if (!shapeOk) {
    throw new Error(`Modelo incompatível: entrada ${input?.dataType} [${input?.shape}], saída [${output?.shape}]`);
  }
  return model;
}

export function getModel(): Promise<TfliteModel> {
  modelPromise ??= loadModel().catch((e) => {
    modelPromise = null; // permite tentar de novo
    throw e;
  });
  return modelPromise;
}

/** RGB (3 bytes por pixel) → Float32 [0,1] no layout NHWC esperado pelo modelo. */
export function rgbToInput(rgb: Uint8Array, width: number, height: number, channels = 3): Float32Array {
  if (width !== INPUT_SIZE || height !== INPUT_SIZE) throw new Error(`Imagem ${width}x${height}, esperado ${INPUT_SIZE}`);
  const out = new Float32Array(INPUT_SIZE * INPUT_SIZE * 3);
  for (let i = 0, o = 0; o < out.length; i += channels) {
    out[o++] = rgb[i] / 255;
    out[o++] = rgb[i + 1] / 255;
    out[o++] = rgb[i + 2] / 255;
  }
  return out;
}

async function resizedJpeg(source: string | VideoThumbnail): Promise<Uint8Array> {
  const ctx = ImageManipulator.manipulate(source);
  let savedUri: string | null = null;
  try {
    const ref = await ctx.resize({ width: INPUT_SIZE, height: INPUT_SIZE }).renderAsync();
    try {
      const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.95, base64: true });
      savedUri = saved.uri;
      if (!saved.base64) throw new Error('Sem dados da imagem reduzida');
      return fromBase64(saved.base64);
    } finally {
      releaseNative(ref);
    }
  } finally {
    releaseNative(ctx);
    if (savedUri) {
      try {
        const f = new File(savedUri);
        if (f.exists) f.delete();
      } catch {
        // limpeza geral do cache na inicialização cobre o resto
      }
    }
  }
}

/** Classifica uma imagem local (file://). Lança se a imagem não puder ser lida. */
export function classifyImage(uri: string): Promise<NsfwProbabilities> {
  return classifySource(uri);
}

async function classifySource(source: string | VideoThumbnail): Promise<NsfwProbabilities> {
  const model = await getModel();
  const jpg = await resizedJpeg(source);
  const decoded = jpeg.decode(jpg, { useTArray: true, formatAsRGBA: false, maxMemoryUsageInMB: 64 });
  wipe(jpg);
  const input = rgbToInput(decoded.data, decoded.width, decoded.height, 3);
  wipe(decoded.data);
  const [out] = await model.run([input.buffer as ArrayBuffer]);
  input.fill(0);
  return toProbabilities(new Float32Array(out));
}

// --- Vídeos -------------------------------------------------------------------
// O vídeo não é reproduzido: o expo-video extrai quadros com o MediaMetadataRetriever do
// sistema, direto na memória (nenhum quadro é gravado em disco). Cada quadro passa pelo
// mesmo modelo das fotos; o vídeo recebe a pontuação do pior quadro.

let framePlayer: VideoPlayer | null = null;

/** Quantos quadros amostrar, espalhados pela duração (em segundos). */
export function frameTimes(durationSec: number): number[] {
  if (!(durationSec > 0)) return [0];
  const count = durationSec < 30 ? 4 : durationSec < 300 ? 8 : 12;
  return Array.from({ length: count }, (_, i) => (durationSec * (i + 0.5)) / count);
}

/**
 * Classifica um vídeo local (file://) por amostragem de quadros. Para no primeiro quadro
 * que `isHit` considera suspeito. Retorna as probabilidades do quadro com maior `score`.
 * Lança se nenhum quadro puder ser lido.
 */
export async function classifyVideo(
  uri: string,
  durationSec: number,
  score: (p: NsfwProbabilities) => number,
  isHit: (p: NsfwProbabilities) => boolean,
): Promise<NsfwProbabilities> {
  await getModel();
  framePlayer ??= createVideoPlayer(null);
  const player = framePlayer;
  player.muted = true;
  await player.replaceAsync({ uri });
  let frames: VideoThumbnail[] = [];
  try {
    frames = await player.generateThumbnailsAsync(frameTimes(durationSec), { maxWidth: 448, maxHeight: 448 });
    let worst: NsfwProbabilities | null = null;
    for (const frame of frames) {
      let p: NsfwProbabilities;
      try {
        p = await classifySource(frame);
      } catch {
        continue; // quadro ilegível; tenta os outros
      }
      if (!worst || score(p) > score(worst)) worst = p;
      if (isHit(p)) break;
    }
    if (!worst) throw new Error('Nenhum quadro do vídeo pôde ser lido');
    return worst;
  } finally {
    frames.forEach(releaseNative);
    // Solta o arquivo do vídeo (o player fica para o próximo).
    player.replace(null);
  }
}

/** Libera o player usado para extrair quadros (fim da análise). */
export function releaseVideoFrames(): void {
  if (!framePlayer) return;
  try {
    framePlayer.release();
  } catch {
    // já liberado
  }
  framePlayer = null;
}
