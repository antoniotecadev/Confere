/**
 * Design tokens do Confere.
 *
 * Regras:
 * - Uma só cor de marca (`primary`); vermelho/laranja/verde só para estados.
 * - Texto nunca abaixo de 13 px; corpo a 17 px (o iOS não faz zoom nos campos a partir de 16 px).
 * - Alvos de toque com pelo menos 44 px (`size.touch`).
 */

export type ColorScheme = 'light' | 'dark';

const light = {
  primary: '#1565C0',
  primaryPressed: '#0D4FA0',
  primarySoft: '#E8F0FB',
  onPrimary: '#FFFFFF',
  accent: '#2196F3',

  background: '#F6F7F9',
  surface: '#FFFFFF',
  surfaceMuted: '#F0F2F5',
  surfacePressed: '#E9ECF1',
  border: '#E1E5EA',
  divider: '#ECEEF2',

  text: '#141821',
  textMuted: '#5A6472',
  textSubtle: '#737D8B',
  textOnDark: '#FFFFFF',

  success: '#2E7D32',
  successSoft: '#E8F5E9',
  warning: '#A85F00',
  warningSoft: '#FFF3E0',
  danger: '#C62828',
  dangerSoft: '#FDECEC',

  overlay: 'rgba(12, 17, 27, 0.5)',
  tabBar: '#FFFFFF',
  skeleton: '#E6E9EE',
};

const dark: typeof light = {
  primary: '#3B82E0',
  primaryPressed: '#2D6CC2',
  primarySoft: 'rgba(59, 130, 224, 0.18)',
  onPrimary: '#FFFFFF',
  accent: '#64B5F6',

  background: '#0E1116',
  surface: '#181C23',
  surfaceMuted: '#20252E',
  surfacePressed: '#272D37',
  border: '#2B313B',
  divider: '#232832',

  text: '#EEF1F5',
  textMuted: '#A7B0BC',
  textSubtle: '#8A94A1',
  textOnDark: '#FFFFFF',

  success: '#66BB6A',
  successSoft: 'rgba(102, 187, 106, 0.16)',
  warning: '#FFB74D',
  warningSoft: 'rgba(255, 183, 77, 0.16)',
  danger: '#EF5350',
  dangerSoft: 'rgba(239, 83, 80, 0.16)',

  overlay: 'rgba(0, 0, 0, 0.6)',
  tabBar: '#151920',
  skeleton: '#232933',
};

export const Colors = { light, dark };
export type ThemeColors = typeof light;

/** Cor de marca fixa (splash, manifest, ícones): não muda com o modo escuro. */
export const BRAND = '#1565C0';
export const SPLASH_BACKGROUND = '#FFFFFF';

export const space = { xxs: 4, xs: 8, sm: 12, md: 16, lg: 20, xl: 24, xxl: 32, xxxl: 40 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;

export const size = { touch: 44, button: 52, buttonSmall: 40, input: 52, icon: 22, tabBar: 60 } as const;

export const type = {
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  footnote: { fontSize: 15, lineHeight: 20, fontWeight: '400' },
  body: { fontSize: 17, lineHeight: 24, fontWeight: '400' },
  bodyStrong: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  subtitle: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' },
  largeTitle: { fontSize: 30, lineHeight: 36, fontWeight: '700' },
  money: { fontSize: 30, lineHeight: 36, fontWeight: '700', fontVariant: ['tabular-nums'] },
} as const;

export interface ShadowStyle {
  boxShadow?: string;
}

export const shadow: Record<'card' | 'raised' | 'none', ShadowStyle> = {
  card: { boxShadow: '0px 1px 2px rgba(16, 24, 40, 0.06), 0px 1px 3px rgba(16, 24, 40, 0.06)' },
  raised: { boxShadow: '0px 4px 12px rgba(16, 24, 40, 0.12)' },
  none: {},
};

export interface Theme {
  scheme: ColorScheme;
  colors: ThemeColors;
  space: typeof space;
  radius: typeof radius;
  size: typeof size;
  type: typeof type;
  shadow: typeof shadow;
}

export function makeTheme(scheme: ColorScheme): Theme {
  return {
    scheme,
    colors: Colors[scheme],
    space,
    radius,
    size,
    type,
    // No modo escuro as sombras quase não se veem: usa-se a borda/superfície
    shadow: scheme === 'dark' ? { card: {}, raised: {}, none: {} } : shadow,
  };
}

export const themes = { light: makeTheme('light'), dark: makeTheme('dark') };
