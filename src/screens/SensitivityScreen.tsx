import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Notice } from '../components/Notice';
import { SecureButton } from '../components/SecureButton';
import { LEVELS, getSensitivity, setSensitivity, type SensitivityLevel } from '../services/sensitivity';
import { colors } from '../theme/colors';
import { fonts, radius, spacing, type } from '../theme/typography';

type Props = { onDone: () => void; onBack: () => void };

const ORDER: SensitivityLevel[] = ['leve', 'moderado', 'rigido'];

/** O "questionário": uma pergunta, três respostas. Define o limite do detector. */
export function SensitivityScreen({ onDone, onBack }: Props) {
  const [level, setLevel] = useState<SensitivityLevel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSensitivity().then((l) => l && setLevel(l)).catch(() => undefined);
  }, []);

  async function save() {
    if (!level || busy) return;
    setBusy(true);
    try {
      await setSensitivity(level);
      onDone();
    } catch {
      setError('Não foi possível salvar a preferência. Tente novamente.');
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content}>
        <Ionicons name="options-outline" size={34} color={colors.champagne} accessibilityElementsHidden />
        <Text style={type.title} accessibilityRole="header">
          Quão rigoroso deve ser o detector?
        </Text>
        <Text style={type.subtitle}>
          O AfterHours analisa suas fotos aqui no aparelho e separa as que devem ir para o cofre. Nada é enviado
          para a internet.
        </Text>

        <View style={styles.options} accessibilityRole="radiogroup">
          {ORDER.map((key) => {
            const l = LEVELS[key];
            const selected = level === key;
            return (
              <Pressable
                key={key}
                onPress={() => setLevel(key)}
                style={[styles.option, selected && styles.optionSelected]}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={`${l.title}: ${l.description} Bloqueia acima de ${Math.round(l.threshold * 100)}%.`}
              >
                <Ionicons
                  name={selected ? 'radio-button-on' : 'radio-button-off'}
                  size={22}
                  color={selected ? colors.blue : colors.slate}
                />
                <View style={styles.flex}>
                  <Text style={[type.label, { color: colors.ice }]}>{l.title}</Text>
                  <Text style={type.caption}>{l.description}</Text>
                </View>
                <Text style={[type.caption, styles.pct]}>&gt; {Math.round(l.threshold * 100)}%</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={type.caption}>
          Nenhum detector é perfeito: fotos de praia ou academia podem ser marcadas, e algumas fotos íntimas podem
          passar. Você sempre revisa a lista antes de mover qualquer coisa.
        </Text>

        {error && <Notice message={error} />}

        <SecureButton label="Salvar e continuar" icon="checkmark" onPress={save} disabled={!level} loading={busy} />
        <SecureButton label="Voltar" icon="arrow-back" variant="ghost" onPress={onBack} disabled={busy} />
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
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  options: { gap: spacing.sm },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.burgundy,
  },
  optionSelected: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  pct: { color: colors.champagne, fontFamily: fonts.mono },
});
