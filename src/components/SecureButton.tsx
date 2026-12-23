import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '../theme/colors';
import { radius, spacing, touch, type } from '../theme/typography';

type Variant = 'primary' | 'ghost' | 'danger' | 'icon';

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: ComponentProps<typeof Ionicons>['name'];
  loading?: boolean;
  disabled?: boolean;
  /** Texto para leitores de tela, quando o rótulo visível não basta. */
  accessibilityHint?: string;
  hideLabel?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function SecureButton({
  label,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  accessibilityHint,
  hideLabel = false,
  style,
}: Props) {
  const inactive = disabled || loading;
  // Estilo Bug: primário azul sólido (texto escuro), perigo em contorno vermelho, demais em texto claro.
  const fg = variant === 'primary' ? colors.onAccent : variant === 'danger' ? colors.bad : variant === 'icon' ? colors.blue : colors.fg;

  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      hitSlop={variant === 'icon' ? 8 : 0}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        pressed && !inactive && styles.pressed,
        inactive && styles.inactive,
        style,
      ]}
    >
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator color={fg} size="small" />
        ) : (
          icon && <Ionicons name={icon} size={variant === 'icon' ? 24 : 18} color={fg} />
        )}
        {!hideLabel && <Text style={[type.label, { color: fg }]}>{label}</Text>}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touch.min,
    minWidth: touch.min,
    borderRadius: radius.btn,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  primary: { backgroundColor: colors.blue },
  danger: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.bad },
  ghost: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  icon: { paddingHorizontal: spacing.sm, backgroundColor: colors.burgundy, borderWidth: 1, borderColor: colors.hairline },
  pressed: { opacity: 0.85, transform: [{ scale: 0.97 }] },
  inactive: { opacity: 0.45 },
});
