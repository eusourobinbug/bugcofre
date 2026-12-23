import { requireOptionalNativeModule } from 'expo';

export type ManageMediaStatus = 'granted' | 'denied' | 'unsupported';

type MediaToolsModule = {
  manageMediaStatus(): ManageMediaStatus;
  openManageMediaSettings(): boolean;
  existing(ids: string[]): Promise<string[]>;
  deleteDirect(ids: string[]): Promise<{ deleted: number; errors: string[] }>;
};

// Parte Android do módulo local (veja android/MediaToolsModule.kt). Ausente no iOS/Expo Go.
export default requireOptionalNativeModule<MediaToolsModule>('AfterHoursMediaTools');
