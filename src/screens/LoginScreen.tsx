import { useCallback, useEffect, useState } from 'react';
import { Animated, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice } from '../components/Notice';
import { PinInput } from '../components/PinInput';
import { SecureButton } from '../components/SecureButton';
import { getBiometricAvailability, unlockWithBiometrics, type BiometricAvailability } from '../services/biometric';
import { PIN_LENGTH, getRetryAt, unlockWithPin } from '../services/security';
import { colors } from '../theme/colors';
import { spacing, type } from '../theme/typography';

const WRONG_PIN = 'Curioso demais? Acesso negado.';

function useShake() {
  const [value] = useState(() => new Animated.Value(0));
  const shake = useCallback(() => {
    value.setValue(0);
    Animated.sequence(
      [10, -10, 6, -6, 0].map((toValue) => Animated.timing(value, { toValue, duration: 45, useNativeDriver: true })),
    ).start();
  }, [value]);
  return { style: { transform: [{ translateX: value }] }, shake };
}

function formatWait(ms: number): string {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`;
}

type Props = { onForgot: () => void };

export function LoginScreen({ onForgot }: Props) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [bio, setBio] = useState<BiometricAvailability | null>(null);
  const { style: shakeStyle, shake } = useShake();

  useEffect(() => {
    getRetryAt().then(setRetryAt).catch(() => undefined);
    getBiometricAvailability().then(setBio).catch(() => setBio(null));
  }, []);

  const waiting = retryAt > now;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  async function submit(value = pin) {
    if (value.length !== PIN_LENGTH || busy || waiting) return;
    setBusy(true);
    setError(null);
    setPin('');
    try {
      const r = await unlockWithPin(value);
      if (r.ok) return; // a navegação troca de tela
      if (r.reason === 'interrupted') {
        setError('O app saiu de foco durante a verificação. Digite o PIN novamente.');
      } else {
        setError(WRONG_PIN);
        setRetryAt(r.retryAt);
        setNow(Date.now());
        shake();
      }
    } catch {
      setError('Não foi possível verificar o PIN agora. Tente novamente.');
    }
    setBusy(false);
  }

  async function useBiometrics() {
    setBusy(true);
    setError(null);
    const r = await unlockWithBiometrics();
    if (!r.ok) {
      setError(r.message);
      if (r.reason === 'invalidated') getBiometricAvailability().then(setBio).catch(() => undefined);
      setBusy(false);
    }
  }

  const showBio = !!bio?.available && bio.enabled;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brandBlock}>
            <Text style={type.brand} accessibilityRole="header" accessibilityLabel="AfterHours">
              After<Text style={{ color: colors.red }}>Hours</Text>
            </Text>
            <View style={styles.rule} />
            <Text style={[type.subtitle, styles.center]}>Luzes apagadas. Segredos liberados.</Text>
          </View>

          <Animated.View style={[styles.fields, shakeStyle]}>
            <PinInput
              value={pin}
              onChange={(v) => {
                setPin(v);
                if (error) setError(null);
                if (v.length === PIN_LENGTH) submit(v);
              }}
              placeholder="Sussurre seu código..."
              accessibilityLabel="PIN do cofre"
              invalid={error === WRONG_PIN}
              editable={!busy && !waiting}
              onSubmit={() => submit()}
              autoFocus={!showBio}
            />
          </Animated.View>

          {error && <Notice message={error} />}
          {waiting && (
            <Text style={[type.caption, styles.center]} accessibilityLiveRegion="polite">
              Muitas tentativas. Tente novamente em {formatWait(retryAt - now)}.
            </Text>
          )}

          <SecureButton
            label="Entrar no quarto"
            icon="lock-open-outline"
            onPress={() => submit()}
            disabled={pin.length !== PIN_LENGTH || waiting}
            loading={busy}
          />
          {showBio && (
            <SecureButton
              label={`Usar ${bio.label}`}
              icon="finger-print"
              variant="ghost"
              onPress={useBiometrics}
              disabled={busy}
              accessibilityHint="Abre o prompt de biometria do sistema"
            />
          )}
          <SecureButton
            label="Esqueci meu PIN / Usar Chave de Recuperação"
            icon="key-outline"
            variant="ghost"
            onPress={onForgot}
            disabled={busy}
            accessibilityHint="Abre a tela para redefinir o PIN com a chave de recuperação"
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.onyx },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.md,
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
  },
  brandBlock: { alignItems: 'center', gap: spacing.sm, marginBottom: spacing.lg },
  rule: { width: 48, height: 1, backgroundColor: colors.champagne, opacity: 0.7 },
  center: { textAlign: 'center' },
  fields: { width: '100%' },
});
