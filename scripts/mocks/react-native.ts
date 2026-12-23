// Só o que os serviços testados usam de react-native.
export const AppState = { currentState: 'active' as string };
export const Platform = { OS: 'android' as const, Version: 34 };

export const __headless: Record<string, () => () => Promise<void>> = {};
export const AppRegistry = {
  registerHeadlessTask(name: string, provider: () => () => Promise<void>) {
    __headless[name] = provider;
  },
};

export const PermissionsAndroid = {
  PERMISSIONS: { POST_NOTIFICATIONS: 'android.permission.POST_NOTIFICATIONS' },
  async check() {
    return true;
  },
  async request() {
    return 'granted';
  },
};
