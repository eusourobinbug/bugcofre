import * as SecureStore from 'expo-secure-store';

// Nível de rigor do detector automático. Pura lógica + preferência salva no aparelho.

export type SensitivityLevel = 'leve' | 'moderado' | 'rigido';

/** Ordem de saída do modelo GantMan nsfw_model (class_labels.txt). */
export const NSFW_CLASSES = ['drawings', 'hentai', 'neutral', 'porn', 'sexy'] as const;
export type NsfwClass = (typeof NSFW_CLASSES)[number];
export type NsfwProbabilities = Record<NsfwClass, number>;

export const LEVELS: Record<
  SensitivityLevel,
  { title: string; description: string; threshold: number; counts: NsfwClass[] }
> = {
  leve: {
    title: 'Leve',
    description: 'Apenas nudez explícita.',
    threshold: 0.85,
    counts: ['porn', 'hentai'],
  },
  moderado: {
    title: 'Moderado',
    description: 'Fotos sensuais, lingerie, biquíni.',
    threshold: 0.6,
    counts: ['porn', 'hentai', 'sexy'],
  },
  rigido: {
    title: 'Rígido',
    description: 'Qualquer pele muito exposta.',
    threshold: 0.35,
    counts: ['porn', 'hentai', 'sexy'],
  },
};

export function toProbabilities(output: ArrayLike<number>): NsfwProbabilities {
  if (output.length !== NSFW_CLASSES.length) throw new Error(`Saída do modelo com ${output.length} classes`);
  const p = {} as NsfwProbabilities;
  NSFW_CLASSES.forEach((c, i) => {
    const v = Number(output[i]);
    p[c] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  });
  return p;
}

/**
 * Pontuação de 0 a 1 segundo o nível: Leve soma só as classes explícitas (porn, hentai);
 * Moderado e Rígido somam também "sexy". O modelo é softmax, então a soma fica em [0, 1].
 */
export function scoreFor(p: NsfwProbabilities, level: SensitivityLevel): number {
  return Math.min(1, LEVELS[level].counts.reduce((sum, c) => sum + p[c], 0));
}

export function shouldBlock(p: NsfwProbabilities, level: SensitivityLevel): boolean {
  return scoreFor(p, level) > LEVELS[level].threshold;
}

// --- Preferência ---------------------------------------------------------------

const SS: SecureStore.SecureStoreOptions = {
  keychainService: 'afterhours.vault',
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
const KEY = 'ah_v1_nsfw_level';

export async function getSensitivity(): Promise<SensitivityLevel | null> {
  const v = await SecureStore.getItemAsync(KEY, SS);
  return v === 'leve' || v === 'moderado' || v === 'rigido' ? v : null;
}

export async function setSensitivity(level: SensitivityLevel): Promise<void> {
  await SecureStore.setItemAsync(KEY, level, SS);
}
