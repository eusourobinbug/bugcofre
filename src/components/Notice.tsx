import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/colors';
import { radius, spacing, type } from '../theme/typography';

type Props = { message: string; tone?: 'error' | 'info' };

/** Mensagem curta anunciada a leitores de tela. Texto gelo sobre fundo carmesim suave (contraste AA). */
export function Notice({ message, tone = 'error' }: Props) {
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.box, tone === 'error' ? styles.error : styles.info]}
    >
      <Text style={[type.body, styles.text]}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    borderRadius: radius.sm,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    borderLeftWidth: 3,
  },
  error: { backgroundColor: colors.crimsonSoft, borderLeftColor: colors.crimson },
  info: { backgroundColor: colors.burgundy, borderLeftColor: colors.champagne },
  text: { fontSize: 14, lineHeight: 20 },
});
