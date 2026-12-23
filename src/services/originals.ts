import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';

import { OperationAbortedError, fingerprintPlainFile } from './cryptoFile';
import { deleteFromGallery, describeGalleryDelete } from './galleryDelete';
import { currentGeneration, isGenerationActive, withSystemUI } from './session';
import { getItemMeta, verifyItem } from './vault';

// Remoção do original na galeria do sistema, apenas por pedido explícito e somente
// depois de provar que a cópia cifrada está íntegra e é idêntica ao original.

export type OriginalRemovalResult =
  | { status: 'deleted' }
  | { status: 'kept'; message: string };

const kept = (message: string): OriginalRemovalResult => ({ status: 'kept', message });

export async function removeOriginal(id: string, onStage: (stage: string) => void): Promise<OriginalRemovalResult> {
  const gen = currentGeneration();
  const shouldAbort = () => !isGenerationActive(gen);

  const meta = await getItemMeta(id);
  if (!meta) return kept('A cópia do cofre não pôde ser lida, então o original foi mantido.');
  if (!meta.sourceAssetId) {
    return kept('O sistema não informou um identificador confiável do original na importação. Sem ele não dá para verificar qual arquivo apagar, então o original foi mantido.');
  }

  try {
    onStage('Verificando a cópia guardada…');
    if (!(await verifyItem(id))) return kept('A cópia guardada não passou na verificação de integridade. O original foi mantido.');

    onStage('Pedindo acesso à galeria…');
    const perm = await withSystemUI(() => MediaLibrary.requestPermissionsAsync(false, ['photo', 'video']));
    if (!perm.granted) return kept('Sem permissão de acesso à galeria, o original foi mantido.');

    onStage('Comparando com o original…');
    let info: MediaLibrary.AssetInfo;
    try {
      info = await MediaLibrary.getAssetInfoAsync(meta.sourceAssetId, { shouldDownloadFromNetwork: false });
    } catch {
      return kept('O original não foi encontrado ou não está acessível ao app (acesso limitado à galeria?). Nada foi apagado.');
    }
    const localUri = info.localUri;
    if (!localUri || !localUri.startsWith('file://')) {
      return kept('O original não está disponível localmente (pode estar só na nuvem). Nada foi apagado.');
    }

    let original: { size: number; fingerprint: string };
    try {
      original = await fingerprintPlainFile(new File(localUri), shouldAbort);
    } catch (e) {
      if (e instanceof OperationAbortedError) throw e;
      return kept('Não foi possível ler o original para comparação. Nada foi apagado.');
    }
    if (original.size !== meta.size || original.fingerprint !== meta.fingerprint) {
      return kept('O arquivo da galeria não é idêntico à cópia guardada (o sistema pode tê-lo convertido ou editado). Por segurança, o original foi mantido.');
    }
    if (shouldAbort()) throw new OperationAbortedError();

    onStage('Aguardando a confirmação do sistema…');
    // iOS e Android 11+ mostram o diálogo nativo de exclusão; cancelar devolve false/erro.
    const del = await deleteFromGallery([meta.sourceAssetId]);
    return del.remaining === 0 ? { status: 'deleted' } : kept(describeGalleryDelete(del, ['original', 'originais']));
  } catch (e) {
    if (e instanceof OperationAbortedError) return kept('O cofre foi trancado durante a verificação. Nada foi apagado.');
    return kept('Algo falhou durante a verificação. Nada foi apagado.');
  }
}
