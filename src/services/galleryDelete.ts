import * as MediaLibrary from 'expo-media-library';
import { AppState, Platform } from 'react-native';

import MediaTools, { type ManageMediaStatus } from '../../modules/afterhours-scan-service/mediaTools';
import { withSystemUI } from './session';

/*
 * Apagar originais da galeria do aparelho. Quem chama já pediu a confirmação explícita
 * do usuário no próprio app.
 *
 * - Com "Acesso a todos os arquivos" ativo (Android 11+), apaga direto o registro e o arquivo.
 * - Sem ela, usa o diálogo de exclusão do sistema (expo-media-library).
 * - Depois confere na galeria quais itens ainda existem e relata o resultado real, em vez
 *   de confiar só na resposta da API.
 */

export type GalleryDeleteResult = {
  deleted: number;
  remaining: number;
  /** O usuário recusou o diálogo do sistema. */
  cancelled: boolean;
  /** Mensagem técnica da falha, se houve. */
  error: string | null;
  /** Estado da permissão especial no momento (para sugerir ativá-la). */
  permission: ManageMediaStatus;
};

export function manageMediaStatus(): ManageMediaStatus {
  if (Platform.OS !== 'android' || !MediaTools) return 'unsupported';
  try {
    return MediaTools.manageMediaStatus();
  } catch {
    return 'unsupported';
  }
}

/**
 * Abre a tela do Android "Acesso a todos os arquivos" do AfterHours. Conta como
 * diálogo do sistema (não tranca o cofre ao sair do app, dentro do prazo de SYSTEM_UI_GRACE_MS);
 * resolve quando o usuário volta.
 */
export function openManageMediaSettings(): Promise<boolean> {
  return withSystemUI(
    () =>
      new Promise<boolean>((resolve) => {
        let opened = false;
        try {
          opened = MediaTools?.openManageMediaSettings() ?? false;
        } catch {
          opened = false;
        }
        if (!opened) {
          resolve(false);
          return;
        }
        let left = false;
        const sub = AppState.addEventListener('change', (s) => {
          if (s !== 'active') left = true;
          else if (left) {
            sub.remove();
            resolve(true);
          }
        });
      }),
  );
}

async function stillThere(ids: string[], fallback: string[]): Promise<string[]> {
  if (!MediaTools) return fallback;
  try {
    return await MediaTools.existing(ids);
  } catch {
    return fallback;
  }
}

export async function deleteFromGallery(assetIds: string[]): Promise<GalleryDeleteResult> {
  const ids = Array.from(new Set(assetIds));
  const permission = manageMediaStatus();
  const result: GalleryDeleteResult = { deleted: 0, remaining: 0, cancelled: false, error: null, permission };
  if (ids.length === 0) return result;

  let pending = ids;
  if (permission === 'granted' && MediaTools) {
    try {
      const r = await MediaTools.deleteDirect(pending);
      if (r.errors?.length) result.error = r.errors.join('; ');
    } catch (e) {
      result.error = String((e as Error)?.message ?? e);
    }
    pending = await stillThere(pending, pending);
  }

  if (pending.length > 0) {
    let ok = false;
    try {
      ok = await withSystemUI(() => MediaLibrary.deleteAssetsAsync(pending));
      if (!ok) result.cancelled = true;
    } catch (e) {
      const msg = String((e as Error)?.message ?? e);
      if (/grant|cancel|denied/i.test(msg)) result.cancelled = true;
      else result.error = msg;
    }
    pending = await stillThere(pending, ok ? [] : pending);
  }

  result.remaining = pending.length;
  result.deleted = ids.length - pending.length;
  return result;
}

/** Texto para o usuário a partir do resultado. */
export function describeGalleryDelete(r: GalleryDeleteResult, noun: [string, string] = ['original', 'originais']): string {
  const n = (k: number) => `${k} ${k === 1 ? noun[0] : noun[1]}`;
  const parts: string[] = [];
  if (r.deleted) parts.push(`${n(r.deleted)} apagado${r.deleted === 1 ? '' : 's'} da galeria.`);
  if (r.remaining) {
    parts.push(`${n(r.remaining)} continua${r.remaining === 1 ? '' : 'm'} na galeria`);
    if (r.cancelled) parts[parts.length - 1] += ' (exclusão cancelada no diálogo do sistema).';
    else if (r.error) parts[parts.length - 1] += ` (o sistema recusou: ${r.error}).`;
    else parts[parts.length - 1] += '.';
    if (r.permission === 'denied') {
      parts.push('Ative "Acesso total à galeria" na tela do cofre para o app apagar direto.');
    }
  }
  return parts.join(' ');
}
