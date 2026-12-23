import * as ImagePicker from 'expo-image-picker';

import type { MediaKind } from './cryptoFile';
import { withSystemUI } from './session';

// Importação manual pelo seletor do sistema (Photo Picker no Android 13+, PHPicker no
// iOS). Não exige permissão de galeria e o app só recebe o que o usuário escolher.

export const MAX_SELECTION = 20;
export const MAX_FILE_BYTES = 4 * 1024 * 1024 * 1024 - 1;

const IMAGE_TYPES: Record<string, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/heic': ['heic'],
  'image/heif': ['heif', 'heic'],
  'image/webp': ['webp'],
  'image/gif': ['gif'],
};

const VIDEO_TYPES: Record<string, string[]> = {
  'video/mp4': ['mp4', 'm4v'],
  'video/quicktime': ['mov'],
  'video/3gpp': ['3gp'],
  'video/webm': ['webm'],
};

const EXT_TO_MIME: Record<string, string> = {};
for (const table of [IMAGE_TYPES, VIDEO_TYPES]) {
  for (const [mime, exts] of Object.entries(table)) {
    for (const ext of exts) EXT_TO_MIME[ext] ??= mime;
  }
}

/** Tipo MIME de imagem suportada pela extensão, ou null. */
export function imageMimeForExtension(ext: string): string | null {
  const mime = EXT_TO_MIME[ext.toLowerCase()];
  return mime && mime in IMAGE_TYPES ? mime : null;
}

/** Tipo MIME de vídeo suportado pela extensão, ou null. */
export function videoMimeForExtension(ext: string): string | null {
  const mime = EXT_TO_MIME[ext.toLowerCase()];
  return mime && mime in VIDEO_TYPES ? mime : null;
}

export type ValidatedAsset = {
  uri: string;
  kind: MediaKind;
  mime: string;
  ext: string;
  width: number;
  height: number;
  durationMs: number | null;
  sourceAssetId: string | null;
  declaredSize: number | null;
};

export type RejectedAsset = { reason: string };

function extensionOf(uri: string): string {
  const clean = uri.split(/[?#]/)[0];
  const name = clean.substring(clean.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.substring(dot + 1).toLowerCase() : '';
}

export function validateAsset(a: ImagePicker.ImagePickerAsset): ValidatedAsset | RejectedAsset {
  if (!a.uri.startsWith('file://')) return { reason: 'origem não suportada' };

  const ext = extensionOf(a.uri);
  const declaredMime = a.mimeType?.toLowerCase() ?? null;
  const mime = declaredMime ?? EXT_TO_MIME[ext];
  if (!mime) return { reason: 'formato não suportado' };

  const isImage = mime in IMAGE_TYPES;
  const isVideo = mime in VIDEO_TYPES;
  if (!isImage && !isVideo) return { reason: 'formato não suportado' };

  const allowedExts = (isImage ? IMAGE_TYPES : VIDEO_TYPES)[mime];
  if (!allowedExts.includes(ext)) return { reason: 'extensão não confere com o tipo do arquivo' };

  const pickerKind = a.type === 'video' || a.type === 'pairedVideo' ? 'video' : a.type ? 'image' : null;
  const kind: MediaKind = isVideo ? 'video' : 'image';
  if (pickerKind && pickerKind !== kind) return { reason: 'tipo do arquivo inconsistente' };

  if (a.fileSize !== undefined && a.fileSize > MAX_FILE_BYTES) return { reason: 'arquivo maior que 4 GB' };

  return {
    uri: a.uri,
    kind,
    mime,
    ext,
    width: a.width || 0,
    height: a.height || 0,
    // expo-image-picker informa duração em milissegundos.
    durationMs: kind === 'video' && a.duration ? Math.round(a.duration) : null,
    sourceAssetId: a.assetId ?? null,
    declaredSize: a.fileSize ?? null,
  };
}

export type PickResult =
  | { status: 'cancelled' }
  | { status: 'picked'; accepted: ValidatedAsset[]; rejected: RejectedAsset[] }
  | { status: 'error'; message: string };

export async function pickMedia(): Promise<PickResult> {
  try {
    const result = await withSystemUI(() =>
      ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_SELECTION,
        allowsEditing: false,
        quality: 1,
        exif: false,
        base64: false,
        // Sem recompressão: o arquivo importado é idêntico ao original sempre que a
        // plataforma permitir, o que viabiliza verificar antes de excluir o original.
        videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
        // Permite ao iOS baixar do iCloud do próprio usuário um item que não está no aparelho.
        shouldDownloadFromNetwork: true,
      }),
    );
    if (result.canceled || !result.assets?.length) return { status: 'cancelled' };

    const accepted: ValidatedAsset[] = [];
    const rejected: RejectedAsset[] = [];
    for (const a of result.assets) {
      const v = validateAsset(a);
      if ('reason' in v) rejected.push(v);
      else accepted.push(v);
    }
    return { status: 'picked', accepted, rejected };
  } catch {
    return {
      status: 'error',
      message: 'Não foi possível abrir ou ler a seleção. Se o item estiver só na nuvem, tente novamente com conexão.',
    };
  }
}
