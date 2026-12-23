import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice } from '../components/Notice';
import { PinInput } from '../components/PinInput';
import { SecureButton } from '../components/SecureButton';
import { PIN_LENGTH, RECOVERY_KEY_LENGTH, getRetryAt, normalizeRecoveryKey, recoverWithKey } from '../services/security';
import { colors } from '../theme/colors';
import { fonts, radius, spacing, touch, type } from '../theme/typography';

type Props = { onBack: () => void };

function formatWait(ms: number): string {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`;
}

/** Mantém só caracteres válidos e insere os hífens enquanto o usuário digita. */
function maskKey(input: string): string {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, RECOVERY_KEY_LENGTH);
  return raw.match(/.{1,4}/g)?.join('-') ?? '';
}

export function RecoverScreen({ onBack }: Props) {
  const [key, setKey] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const pinRef = useRef<TextInput>(null);
  const confirmRef = useRef<TextInput>(null);

  useEffect(() => {
    getRetryAt().then(setRetryAt).catch(() => undefined);
  }, []);

  const waiting = retryAt > now;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waiting]);

  const keyComplete = normalizeRecoveryKey(key) !== null;
  const ready = keyComplete && pin.length === PIN_LENGTH && confirm.length === PIN_LENGTH && !waiting;

  async function submit() {
    if (!ready || busy) return;
    if (pin !== confirm) {
      setError('Os PINs novos não conferem. Digite novamente.');
      setConfirm('');
      confirmRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const [k, p] = [key, pin];
    try {
      const r = await recoverWithKey(k, p);
      if (r.ok) return; // a navegação mostra a chave nova e depois a galeria
      setPin('');
      setConfirm('');
      switch (r.reason) {
        case 'wrong-key':
          setError('Chave de recuperação incorreta.');
          setRetryAt(r.retryAt);
          setNow(Date.now());
          break;
        case 'throttled':
          setRetryAt(r.retryAt);
          setNow(Date.now());
          break;
        case 'invalid-key-format':
          setError(`A chave tem ${RECOVERY_KEY_LENGTH} caracteres, no formato XXXX-XXXX-XXXX-XXXX.`);
          break;
        case 'invalid-pin':
          setError(`O PIN novo precisa ter ${PIN_LENGTH} dígitos.`);
          break;
        case 'not-configured':
          setError('Este cofre foi criado antes da chave de recuperação existir e não tem uma. Sem o PIN não há como abri-lo.');
          break;
        case 'interrupted':
          setError('O PIN foi trocado, mas o app saiu de foco. Entre com o PIN novo: a chave de recuperação nova será mostrada.');
          break;
      }
    } catch {
      setError('Não foi possível concluir a recuperação agora. Tente novamente.');
    }
    setBusy(false);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Ionicons name="key-outline" size={34} color={colors.champagne} accessibilityElementsHidden />
          <Text style={type.title} accessibilityRole="header">
            Usar chave de recuperação
          </Text>
          <Text style={type.subtitle}>
            Digite a chave que você anotou ao criar o cofre e escolha um PIN novo. Suas fotos e vídeos continuam onde
            estão.
          </Text>

          <TextInput
            value={key}
            onChangeText={(t) => {
              setKey(maskKey(t));
              setError(null);
              if (normalizeRecoveryKey(t) !== null) pinRef.current?.focus();
            }}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            placeholderTextColor={colors.slate}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            textContentType="none"
            importantForAutofill="no"
            spellCheck={false}
            keyboardType={Platform.OS === 'android' ? 'visible-password' : 'ascii-capable'}
            maxLength={RECOVERY_KEY_LENGTH + 3}
            editable={!busy && !waiting}
            accessibilityLabel="Chave de recuperação"
            accessibilityHint={`${RECOVERY_KEY_LENGTH} letras e números`}
            style={[styles.keyInput, error?.startsWith('Chave') && styles.invalid]}
            autoFocus
          />

          <View style={styles.fields}>
            <PinInput
              ref={pinRef}
              value={pin}
              onChange={(v) => {
                setPin(v);
                setError(null);
                if (v.length === PIN_LENGTH) confirmRef.current?.focus();
              }}
              placeholder="PIN novo"
              accessibilityLabel="PIN novo"
              editable={!busy && !waiting}
            />
            <PinInput
              ref={confirmRef}
              value={confirm}
              onChange={(v) => {
                setConfirm(v);
                setError(null);
              }}
              placeholder="Confirme o PIN novo"
              accessibilityLabel="Confirmar PIN novo"
              editable={!busy && !waiting}
              onSubmit={submit}
            />
          </View>

          {error && <Notice message={error} />}
          {waiting && (
            <Text style={[type.caption, styles.center]} accessibilityLiveRegion="polite">
              Muitas tentativas. Tente novamente em {formatWait(retryAt - now)}.
            </Text>
          )}

          <SecureButton label="Redefinir PIN" icon="refresh" onPress={submit} disabled={!ready} loading={busy} />
          {busy && <Text style={[type.caption, styles.center]}>Conferindo a chave…</Text>}
          <SecureButton label="Voltar" icon="arrow-back" variant="ghost" onPress={onBack} disabled={busy} />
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
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  fields: { gap: spacing.md },
  center: { textAlign: 'center' },
  keyInput: {
    width: '100%',
    minHeight: touch.min + 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.burgundyDeep,
    color: colors.ice,
    fontSize: 20,
    letterSpacing: 2,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
    fontFamily: fonts.mono,
  },
  invalid: { borderColor: colors.crimson },
});
