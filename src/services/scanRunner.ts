import { AppRegistry, PermissionsAndroid, Platform } from 'react-native';

import ScanService from '../../modules/afterhours-scan-service';
import { describeGalleryDelete } from './galleryDelete';
import { moveHitsToVault, scanGallery, type ScanHit, type ScanMedia, type ScanProgress, type ScanSummary } from './galleryScan';
import {
  clearCheckpoint,
  ensureScanKey,
  loadCheckpoint,
  releaseScanKey,
  saveCheckpoint,
  type ScanCheckpoint,
} from './scanState';
import type { SensitivityLevel } from './sensitivity';
import { isUnlocked, registerLockCleanup, withSystemUI } from './session';

/*
 * Dono da análise em andamento. Fica fora das telas: trancar o cofre (tela bloqueada,
 * app em segundo plano) troca a tela pelo PIN, mas a análise continua aqui.
 *
 * No Android, um serviço em primeiro plano (modules/afterhours-scan-service) mantém o
 * processo e os timers do JavaScript ativos com a tela apagada e mostra uma notificação
 * neutra, oculta na tela de bloqueio.
 */

export type MoveState = {
  moving: boolean;
  /** Etapa atual ("Cifrando 3 de 12…"). */
  label: string | null;
  done: number;
  total: number;
  /** Resultado da última movimentação (incrementa `seq` a cada uma). */
  result: { message: string; tone: 'error' | 'info' } | null;
  seq: number;
  /** Fase do detector depois de mover. */
  after: 'paused' | 'review';
};

export type RunnerState = {
  move: MoveState;
  running: boolean;
  level: SensitivityLevel | null;
  media: ScanMedia | null;
  progress: ScanProgress | null;
  hits: ScanHit[];
  /** Resultado da última análise que terminou ou foi pausada. */
  summary: ScanSummary | null;
  error: 'model' | 'start' | null;
};

const TASK = 'AfterHoursScan';
let state: RunnerState = {
  move: { moving: false, label: null, done: 0, total: 0, result: null, seq: 0, after: 'review' },
  running: false, level: null, media: null, progress: null, hits: [], summary: null, error: null };
let stopRequested = false;
let finished: Promise<void> = Promise.resolve();
const listeners = new Set<(s: RunnerState) => void>();

function set(patch: Partial<RunnerState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
}

export function getRunnerState(): RunnerState {
  return state;
}

export function subscribeRunner(fn: (s: RunnerState) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Trancar sem análise rodando tira a chave da análise da memória. */
registerLockCleanup(() => {
  if (!state.running) releaseScanKey();
});

/** Tarefa headless do serviço Android: dura enquanto a análise estiver rodando. */
export function registerScanTask(): void {
  AppRegistry.registerHeadlessTask(TASK, () => async () => {
    await finished;
  });
}

let askedNotifications = false;
async function askNotificationsOnce() {
  if (askedNotifications || Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  askedNotifications = true;
  const perm = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  try {
    if (await PermissionsAndroid.check(perm)) return;
    // Sem a permissão a análise roda igual; só a notificação de progresso não aparece.
    await withSystemUI(() => PermissionsAndroid.request(perm));
  } catch {
    // ignora
  }
}

const notifyText = (p: ScanProgress | null) =>
  p && p.total ? `Analisando a galeria (${p.scanned} de ${p.total})` : 'Analisando a galeria';

/**
 * Começa (ou continua, com `resume`) uma análise. Precisa do cofre aberto para obter a
 * chave da análise; depois disso, segue mesmo com o cofre trancado.
 */
export async function startScan(level: SensitivityLevel, media: ScanMedia, resume: ScanCheckpoint | null): Promise<void> {
  if (state.running || state.move.moving) return;
  if (!(await ensureScanKey())) throw new Error('cofre trancado');
  await askNotificationsOnce();

  stopRequested = false;
  set({
    running: true,
    level,
    media,
    hits: resume ? [...resume.hits] : [],
    progress: resume ? { scanned: resume.scanned, total: resume.total, hits: resume.hits.length, skipped: resume.skipped } : null,
    summary: null,
    error: null,
  });
  let resolveFinished!: () => void;
  finished = new Promise((r) => (resolveFinished = r));
  ScanService?.start(notifyText(state.progress));
  let lastNotify = 0;
  try {
    const summary = await scanGallery(
      level,
      media,
      {
        onProgress: (p) => {
          set({ progress: p });
          if (p.scanned - lastNotify >= 5 || p.scanned === p.total) {
            lastNotify = p.scanned;
            ScanService?.update(notifyText(p), p.scanned, p.total);
          }
        },
        onHit: (h) => set({ hits: state.hits.some((x) => x.assetId === h.assetId) ? state.hits : [...state.hits, h] }),
        shouldStop: () => stopRequested,
      },
      resume,
    );
    set({ running: false, summary });
  } catch (e) {
    const detail = String((e as Error)?.message ?? '');
    set({ running: false, error: detail.startsWith('Modelo incompatível') ? 'model' : 'start' });
  } finally {
    ScanService?.stop();
    if (!isUnlocked()) releaseScanKey();
    resolveFinished();
  }
}

export function pauseScan(): void {
  if (state.running) stopRequested = true;
}

/** Esquece o resultado em memória (ex.: rigor mudou, recomeçar do zero). */
export function resetRunner(): void {
  if (state.running) return;
  set({ level: null, media: null, progress: null, hits: [], summary: null, error: null });
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Move para o cofre os itens escolhidos (já confirmados pelo usuário). Roda fora das
 * telas: dá para voltar à galeria e ver os itens aparecendo um a um. Precisa do cofre
 * aberto; se ele trancar no meio, para e nada é apagado da galeria.
 */
export async function startMove(chosen: ScanHit[], allHits: ScanHit[]): Promise<void> {
  if (state.move.moving || state.running || chosen.length === 0) return;
  const setMove = (patch: Partial<MoveState>) => set({ move: { ...state.move, ...patch } });
  set({ hits: allHits });
  setMove({ moving: true, label: 'Preparando…', done: 0, total: chosen.length, result: null });
  let result: MoveState['result'];
  let after: MoveState['after'] = 'review';
  try {
    const r = await moveHitsToVault(chosen, (p) => {
      if ('index' in p) {
        setMove({
          label: `${p.stage === 'encrypting' ? 'Cifrando' : 'Verificando'} ${p.index + 1} de ${p.total}…`,
          done: p.index + (p.stage === 'verifying' ? p.fraction : 0) * 0.999,
        });
      } else {
        setMove({
          label: p.stage === 'comparing' ? 'Comparando com os originais…' : 'Aguardando a sua confirmação para apagar os originais…',
          done: chosen.length,
        });
      }
    });
    const parts: string[] = [`${plural(r.imported, 'item guardado', 'itens guardados')} no cofre.`];
    if (r.deleteResult) parts.push(describeGalleryDelete(r.deleteResult));
    if (r.keptOriginals && r.originalsDeleted !== false) {
      parts.push(`${r.keptOriginals} original(is) mantido(s) porque não deu para comprovar que eram idênticos à cópia.`);
    }
    if (r.failed) parts.push(`${r.failed} não puderam ser guardados.`);
    if (r.aborted) parts.push('O processo foi interrompido (o cofre trancou?); nada foi apagado da galeria.');
    result = { message: parts.join(' '), tone: r.failed || r.aborted || r.deleteResult?.remaining ? 'error' : 'info' };

    // Sai da lista e do ponto de retomada o que já foi guardado.
    const moved = new Set(chosen.map((h) => h.assetId));
    set({ hits: state.hits.filter((h) => !moved.has(h.assetId)) });
    const cp = await loadCheckpoint().catch(() => null);
    if (cp) {
      cp.hits = cp.hits.filter((h) => !moved.has(h.assetId));
      if (cp.hits.length === 0 && cp.phase === 'done') clearCheckpoint();
      else await saveCheckpoint(cp).catch(() => undefined);
      if (cp.phase === 'paused') after = 'paused';
    }
  } catch {
    result = { message: 'Algo falhou ao mover os itens. Nada foi apagado da galeria.', tone: 'error' };
  }
  setMove({ moving: false, label: null, result, seq: state.move.seq + 1, after });
}
