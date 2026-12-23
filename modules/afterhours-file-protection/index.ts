import { requireOptionalNativeModule } from 'expo';

type FileProtectionModule = {
  protectDirectory(uri: string): boolean;
  isExcludedFromBackup(uri: string): boolean;
};

// Módulo local só para iOS (veja ios/). No Android o backup é desligado pelo
// manifesto (plugins/withAndroidPrivacy.js). Em Expo Go o módulo não existe.
export default requireOptionalNativeModule<FileProtectionModule>('AfterHoursFileProtection');
