import { forwardRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { PIN_LENGTH } from '../services/security';
import { colors } from '../theme/colors';
import { radius, spacing, touch } from '../theme/typography';

type Props = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  accessibilityLabel: string;
  onSubmit?: () => void;
  invalid?: boolean;
  editable?: boolean;
  autoFocus?: boolean;
};

/** Campo numérico mascarado. Sem autofill, sem sugestões e sem salvar no teclado. */
export const PinInput = forwardRef<TextInput, Props>(function PinInput(
  { value, onChange, placeholder, accessibilityLabel, onSubmit, invalid = false, editable = true, autoFocus = false },
  ref,
) {
  return (
    <View style={styles.wrap}>
      <TextInput
        ref={ref}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, PIN_LENGTH))}
        placeholder={placeholder}
        placeholderTextColor={colors.slate}
        secureTextEntry
        keyboardType="number-pad"
        inputMode="numeric"
        maxLength={PIN_LENGTH}
        autoComplete="off"
        autoCorrect={false}
        autoCapitalize="none"
        textContentType="none"
        importantForAutofill="no"
        contextMenuHidden
        editable={editable}
        autoFocus={autoFocus}
        returnKeyType="done"
        onSubmitEditing={onSubmit}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={`${PIN_LENGTH} dígitos`}
        accessibilityState={{ disabled: !editable }}
        style={[styles.input, invalid && styles.invalid, !editable && styles.disabled]}
      />
      <View style={styles.dots} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <View key={i} style={[styles.dot, i < value.length && styles.dotFilled, invalid && styles.dotInvalid]} />
        ))}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: { width: '100%', alignItems: 'center', gap: spacing.sm },
  input: {
    width: '100%',
    minHeight: touch.min + 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.burgundyDeep,
    color: colors.ice,
    fontSize: 22,
    letterSpacing: 10,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
  },
  invalid: { borderColor: colors.crimson },
  disabled: { opacity: 0.5 },
  dots: { flexDirection: 'row', gap: spacing.md },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1, borderColor: colors.champagne },
  dotFilled: { backgroundColor: colors.champagne },
  dotInvalid: { borderColor: colors.crimson },
});
