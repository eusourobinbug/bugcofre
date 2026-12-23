// Módulo nativo falso de "Gerenciamento de mídia": a galeria é o __assetFiles do mock
// do expo-media-library.
import { __assetFiles } from './expo-media-library';

export const __tools = { status: 'denied' as 'granted' | 'denied' | 'unsupported', directCalls: 0 };

export default {
  manageMediaStatus() {
    return __tools.status;
  },
  openManageMediaSettings() {
    return true;
  },
  async existing(ids: string[]) {
    return ids.filter((id) => __assetFiles.has(id));
  },
  async deleteDirect(ids: string[]) {
    if (__tools.status !== 'granted') throw new Error('sem permissão');
    __tools.directCalls++;
    let n = 0;
    for (const id of ids) if (__assetFiles.delete(id)) n++;
    return { deleted: n, errors: [] as string[] };
  },
};
