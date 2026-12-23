import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice } from '../components/Notice';
import { SecureButton } from '../components/SecureButton';
import { confirmRecoveryKeySaved } from '../services/security';
import { colors } from '../theme/colors';
import { fonts, radius, spacing, type } from '../theme/typography';

type Props = { recoveryKey: string; onDone: () => void };

/** Mostra a chave de recuperação uma única vez. Não copia para a área de transferência. */
export function RecoveryKeyScreen({ recoveryKey, onDone }: Props) {
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function done() {
    if (!saved || busy) return;
    setBusy(true);
    try {
      await confirmRecoveryKeySaved();
      onDone();
    } catch {
      setError('Não foi possível registrar a confirmação. Tente novamente.');
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Ionicons name="key" size={34} color={colors.champagne} accessibilityElementsHidden />
        <Text style={type.title} accessibilityRole="header">
          Sua chave de recuperação
        </Text>
        <Text style={type.subtitle}>
          Se você esquecer o PIN, esta chave é o único jeito de voltar a entrar no quarto. Anote à mão e guarde longe do
          celular.
        </Text>

        <View style={styles.keyBox} accessible accessibilityLabel={`Chave de recuperação: ${recoveryKey.split('').join(' ')}`}>
          <Text style={styles.key} selectable={false}>
            {recoveryKey}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={type.caption}>• Ela aparece só agora. O app não guarda a chave, só uma versão cifrada da fechadura.</Text>
          <Text style={type.caption}>• Prints estão bloqueados no app. Escreva em papel ou num gerenciador de senhas.</Text>
          <Text style={type.caption}>• Quem tiver esta chave e o seu celular desbloqueado pode trocar o seu PIN.</Text>
          <Text style={type.caption}>• Sem o PIN e sem esta chave, ninguém (nem você) abre o cofre de novo.</Text>
        </View>

        <Pressable
          onPress={() => setSaved((v) => !v)}
          style={styles.check}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: saved }}
          hitSlop={8}
        >
          <Ionicons name={saved ? 'checkbox' : 'square-outline'} size={24} color={saved ? colors.champagne : colors.slate} />
          <Text style={[type.body, styles.flex]}>Anotei a chave em um lugar seguro</Text>
        </Pressable>

        {error && <Notice message={error} />}

        <SecureButton
          label="Entrar no quarto"
          icon="lock-open-outline"
          onPress={done}
          disabled={!saved}
          loading={busy}
          accessibilityHint="Confirma que a chave foi anotada"
        />
      </ScrollView>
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
  keyBox: {
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.champagne,
    backgroundColor: colors.burgundyDeep,
    alignItems: 'center',
  },
  key: {
    color: colors.ice,
    fontSize: 22,
    letterSpacing: 2,
    fontFamily: fonts.mono,
  },
  card: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.burgundy,
    borderWidth: 1,
    borderColor: colors.hairline,
    gap: spacing.xs,
  },
  check: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
});
