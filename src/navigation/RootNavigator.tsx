import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, StyleSheet, Text, View, type AppStateStatus } from 'react-native';

import { Notice } from '../components/Notice';
import { PrivacyShield } from '../components/PrivacyShield';
import { GalleryScreen } from '../screens/GalleryScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RecoverScreen } from '../screens/RecoverScreen';
import { RecoveryKeyScreen } from '../screens/RecoveryKeyScreen';
import { ScanScreen } from '../screens/ScanScreen';
import { SensitivityScreen } from '../screens/SensitivityScreen';
import { getSensitivity } from '../services/sensitivity';
import { SetupScreen } from '../screens/SetupScreen';
import { ViewerScreen } from '../screens/ViewerScreen';
import { getVaultStatus, takePendingRecoveryKey } from '../services/security';
import { SYSTEM_UI_GRACE_MS, isSystemUIActive, isUnlocked, lockSession, onSessionChange } from '../services/session';
import { prepareStorage, type BackupProtection } from '../services/storage';
import { colors } from '../theme/colors';
import { spacing, type } from '../theme/typography';

// Navegação como máquina de estados: não há pilha que guarde a galeria atrás do PIN.
type Route =
  | { name: 'boot' }
  | { name: 'boot-error' }
  | { name: 'setup'; orphanItems: boolean }
  | { name: 'login' }
  | { name: 'recover' }
  | { name: 'recovery-key'; key: string }
  | { name: 'gallery' }
  | { name: 'sensitivity'; back: 'gallery' | 'scan' }
  | { name: 'scan' }
  | { name: 'viewer'; id: string };

export function RootNavigator() {
  const [route, setRoute] = useState<Route>({ name: 'boot' });
  const [backup, setBackup] = useState<BackupProtection>('unavailable');
  const [shielded, setShielded] = useState(AppState.currentState !== 'active');
  const exemptSince = useRef<number | null>(null);
  const routeRef = useRef<Route>(route);
  routeRef.current = route;
  // Trancou com o detector aberto: ao destrancar, volta para ele (que retoma a análise).
  const returnToScan = useRef(false);

  // Inicialização: estrutura de pastas, limpeza de temporários e estado do cofre.
  useEffect(() => {
    (async () => {
      try {
        setBackup(prepareStorage());
        const status = await getVaultStatus();
        setRoute(status.state === 'locked' ? { name: 'login' } : { name: 'setup', orphanItems: status.orphanItems });
      } catch {
        setRoute({ name: 'boot-error' });
      }
    })();
  }, []);

  // Abrir/trancar a sessão decide a tela. Trancar descarta qualquer rota da galeria.
  useEffect(
    () =>
      onSessionChange((unlocked) => {
        if (!unlocked) {
          // Só lembra se ainda não estava lembrando (a tela de login não apaga o pedido).
          if (routeRef.current.name === 'scan') returnToScan.current = true;
          else if (routeRef.current.name !== 'login' && routeRef.current.name !== 'recover') returnToScan.current = false;
          return setRoute({ name: 'login' });
        }
        // Chave de recuperação recém-gerada (cofre novo ou PIN redefinido): mostra antes da galeria.
        const key = takePendingRecoveryKey();
        if (key) return setRoute({ name: 'recovery-key', key });
        const scan = returnToScan.current;
        returnToScan.current = false;
        setRoute(scan ? { name: 'scan' } : { name: 'gallery' });
      }),
    [],
  );

  // Sair de foco tranca imediatamente, exceto durante diálogos do sistema pedidos
  // pelo próprio usuário (seletor, biometria, exclusão), que têm um prazo máximo.
  useEffect(() => {
    const onChange = (next: AppStateStatus) => {
      if (next !== 'active') {
        setShielded(true);
        if (!isUnlocked()) return;
        if (isSystemUIActive()) {
          exemptSince.current ??= Date.now();
        } else {
          lockSession();
        }
        return;
      }
      if (exemptSince.current !== null) {
        const away = Date.now() - exemptSince.current;
        exemptSince.current = null;
        if (away > SYSTEM_UI_GRACE_MS && isUnlocked()) lockSession();
      }
      setShielded(false);
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, []);

  // Botão voltar do Android: visualizador → galeria; recuperação → login; a tela da
  // chave nova não pode ser pulada com o voltar.
  useEffect(() => {
    const handled = ['viewer', 'recover', 'recovery-key', 'scan', 'sensitivity'];
    if (!handled.includes(route.name)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (route.name === 'viewer' || route.name === 'scan') setRoute({ name: 'gallery' });
      else if (route.name === 'sensitivity') setRoute(route.back === 'scan' ? { name: 'scan' } : { name: 'gallery' });
      else if (route.name === 'recover') setRoute({ name: 'login' });
      return true;
    });
    return () => sub.remove();
  }, [route]);

  async function openScanner() {
    const level = await getSensitivity().catch(() => null);
    setRoute(level ? { name: 'scan' } : { name: 'sensitivity', back: 'gallery' });
  }

  let screen: React.ReactNode;
  switch (route.name) {
    case 'boot':
      screen = (
        <View style={styles.center}>
          <ActivityIndicator color={colors.champagne} />
        </View>
      );
      break;
    case 'boot-error':
      screen = (
        <View style={[styles.center, styles.pad]}>
          <Text style={type.title}>AfterHours</Text>
          <Notice message="Não foi possível preparar o armazenamento seguro deste aparelho. Feche e abra o app novamente." />
        </View>
      );
      break;
    case 'setup':
      screen = <SetupScreen orphanItems={route.orphanItems} />;
      break;
    case 'login':
      screen = <LoginScreen onForgot={() => setRoute({ name: 'recover' })} />;
      break;
    case 'recover':
      screen = <RecoverScreen onBack={() => setRoute({ name: 'login' })} />;
      break;
    case 'recovery-key':
      screen = <RecoveryKeyScreen recoveryKey={route.key} onDone={() => setRoute({ name: 'gallery' })} />;
      break;
    case 'gallery':
      screen = (
        <GalleryScreen
          backupProtection={backup}
          onOpen={(id) => setRoute({ name: 'viewer', id })}
          onRecoveryKey={(key) => setRoute({ name: 'recovery-key', key })}
          onScan={openScanner}
        />
      );
      break;
    case 'sensitivity':
      screen = (
        <SensitivityScreen onDone={() => setRoute({ name: 'scan' })} onBack={() => setRoute(route.back === 'scan' ? { name: 'scan' } : { name: 'gallery' })} />
      );
      break;
    case 'scan':
      screen = (
        <ScanScreen
          onBack={() => setRoute({ name: 'gallery' })}
          onChangeLevel={() => setRoute({ name: 'sensitivity', back: 'scan' })}
        />
      );
      break;
    case 'viewer':
      screen = <ViewerScreen id={route.id} onBack={() => setRoute({ name: 'gallery' })} />;
      break;
  }

  return (
    <View style={styles.root}>
      {screen}
      {shielded && <PrivacyShield />}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.onyx },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  pad: { padding: spacing.lg },
});
