import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '../theme/colors';
import { spacing, type } from '../theme/typography';

/** Cobre a tela inteira quando o app sai de foco ou um diálogo do sistema está aberto. */
export function PrivacyShield() {
  return (
    <View style={styles.shield} accessibilityViewIsModal importantForAccessibility="yes">
      <Ionicons name="lock-closed" size={36} color={colors.champagne} />
      <Text style={[type.brand, styles.brand]}>
        After<Text style={{ color: colors.red }}>Hours</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  shield: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.onyx,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    zIndex: 1000,
    elevation: 1000,
  },
  brand: { fontSize: 30 },
});
