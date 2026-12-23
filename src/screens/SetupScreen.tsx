import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice } from '../components/Notice';
import { PinInput } from '../components/PinInput';
import { SecureButton } from '../components/SecureButton';
import { PIN_LENGTH, createVault } from '../services/security';
import { colors } from '../theme/colors';
import { radius, spacing, type } from '../theme/typography';

type Props = { orphanItems: boolean };

export function SetupScreen({ orphanItems }: Props) {
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const confirmRef = useRef<TextInput>(null);

  const ready = pin.length === PIN_LENGTH && confirm.length === PIN_LENGTH;

  async function submit() {
    if (!ready || busy) return;
    if (pin !== confirm) {
      setError('Os PINs não conferem. Digite novamente.');
      setConfirm('');
      confirmRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const value = pin;
    setPin('');
    setConfirm('');
    try {
      await createVault(value);
      // A navegação reage à abertura da sessão.
    } catch {
      setError('Não foi possível criar a fechadura neste aparelho. Tente novamente.');
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Ionicons name="key-outline" size={34} color={colors.champagne} accessibilityElementsHidden />
          <Text style={type.title} accessibilityRole="header">
            Crie sua palavra de segurança
          </Text>
          <Text style={type.subtitle}>
            Nem tudo foi feito para a luz do dia. Defina um PIN de 4 dígitos para trancar seus segredos.
          </Text>

          <View style={styles.fields}>
            <PinInput
              value={pin}
              onChange={(v) => {
                setPin(v);
                setError(null);
                if (v.length === PIN_LENGTH) confirmRef.current?.focus();
              }}
              placeholder="PIN de 4 dígitos"
              accessibilityLabel="Novo PIN"
              editable={!busy}
              autoFocus
            />
            <PinInput
              ref={confirmRef}
              value={confirm}
              onChange={(v) => {
                setConfirm(v);
                setError(null);
              }}
              placeholder="Confirme o PIN"
              accessibilityLabel="Confirmar PIN"
              invalid={!!error}
              editable={!busy}
              onSubmit={submit}
            />
          </View>

          {error && <Notice message={error} />}

          <SecureButton
            label="Trancar o quarto"
            icon="lock-closed"
            onPress={submit}
            disabled={!ready}
            loading={busy}
            accessibilityHint="Cria o cofre cifrado com este PIN"
            style={styles.cta}
          />
          {busy && <Text style={[type.caption, styles.center]}>Calibrando a fechadura para este aparelho…</Text>}

          <View style={styles.card}>
            <Text style={[type.label, { color: colors.champagne }]}>E se eu esquecer o PIN?</Text>
            <Text style={type.caption}>
              O PIN não fica salvo em lugar nenhum. Logo depois de criar o cofre você verá uma chave de recuperação de 16
              caracteres, uma única vez: anote. Com ela você define um PIN novo sem perder nada. Sem o PIN e sem a chave,
              as fotos e vídeos ficam ilegíveis para sempre: não existe servidor nem suporte que consiga abrir. A biometria,
              se ativada depois, é só um atalho.
            </Text>
          </View>

          {orphanItems && (
            <Notice
              tone="info"
              message="Foram encontrados itens cifrados de uma instalação anterior. Sem a chave antiga eles não podem ser abertos e aparecerão como ilegíveis."
            />
          )}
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
  fields: { gap: spacing.md, marginTop: spacing.sm },
  cta: { marginTop: spacing.sm },
  center: { textAlign: 'center' },
  card: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.burgundy,
    borderWidth: 1,
    borderColor: colors.hairline,
    gap: spacing.xs,
  },
});
