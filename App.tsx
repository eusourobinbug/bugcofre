import * as ScreenCapture from 'expo-screen-capture';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { RootNavigator } from './src/navigation/RootNavigator';
import { colors } from './src/theme/colors';

export default function App() {
  useEffect(() => {
    // Android: FLAG_SECURE (bloqueia captura e deixa a prévia de "recentes" em branco).
    // iOS: oculta o conteúdo em capturas/gravações e desfoca a prévia do seletor de apps.
    ScreenCapture.preventScreenCaptureAsync('afterhours').catch(() => undefined);
    if (Platform.OS === 'ios') ScreenCapture.enableAppSwitcherProtectionAsync(1).catch(() => undefined);
  }, []);

  return (
    <SafeAreaProvider style={styles.root}>
      <StatusBar style="light" />
      <View style={styles.root}>
        <RootNavigator />
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.onyx },
});
