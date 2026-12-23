import { StyleSheet } from 'react-native';

import { colors } from './colors';

/**
 * Fontes do Estilo Bug, embutidas pelo plugin expo-font (app.json). O nome da família é o nome
 * do arquivo sem extensão. Cada peso é um arquivo próprio, então não usamos fontWeight junto.
 */
export const fonts = {
  display: 'ChakraPetch-SemiBold',
  body: 'Inter-Regular',
  bodySemi: 'Inter-SemiBold',
  mono: 'JetBrainsMono-Medium',
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 10, md: 14, btn: 12, pill: 999 } as const;
export const touch = { min: 48 } as const;

export const type = StyleSheet.create({
  brand: {
    fontFamily: fonts.display,
    fontSize: 36,
    letterSpacing: 0.5,
    color: colors.fg,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 32,
    color: colors.fg,
  },
  subtitle: {
    fontFamily: fonts.body,
    fontSize: 16,
    lineHeight: 23,
    color: colors.muted,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: colors.fg,
  },
  caption: {
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: colors.muted,
  },
  label: {
    fontFamily: fonts.bodySemi,
    fontSize: 15,
    letterSpacing: 0.2,
  },
  /** Rótulo de seção: 11px, MAIÚSCULAS, espaçado, cor apagada. */
  section: {
    fontFamily: fonts.bodySemi,
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.muted,
  },
  mono: {
    fontFamily: fonts.mono,
    fontVariant: ['tabular-nums'],
    color: colors.fg,
  },
  error: {
    fontFamily: fonts.bodySemi,
    fontSize: 14,
    lineHeight: 20,
    color: colors.bad,
  },
});
