import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatKz } from '@/utils/price';

type Tone = 'default' | 'muted' | 'primary' | 'success' | 'warning' | 'danger';

interface MoneyProps {
  value: number;
  /** `body` em listas, `subtitle` em cartões, `money` para o total em destaque. */
  size?: 'caption' | 'footnote' | 'body' | 'bodyStrong' | 'subtitle' | 'title' | 'money';
  tone?: Tone;
  /** Mostra "+" nos valores positivos (ex.: diferenças). */
  signed?: boolean;
  style?: StyleProp<TextStyle>;
}

const toneColor = (t: Theme, tone: Tone) =>
  ({
    default: t.colors.text,
    muted: t.colors.textMuted,
    primary: t.colors.primary,
    success: t.colors.success,
    warning: t.colors.warning,
    danger: t.colors.danger,
  })[tone];

/** Valor em kwanzas sempre no mesmo formato ("2 500 Kz", "19,50 Kz"), com algarismos alinhados. */
export function Money({ value, size = 'bodyStrong', tone = 'default', signed = false, style }: MoneyProps) {
  const theme = useTheme();
  const text = `${signed && value > 0 ? '+' : ''}${formatKz(value)}`;
  return (
    <Text
      style={[theme.type[size], styles.tabular, { color: toneColor(theme, tone) }, style]}
      accessibilityLabel={`${signed && value > 0 ? 'mais ' : ''}${formatKz(value, { withUnit: false })} kwanzas`}
    >
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({ tabular: { fontVariant: ['tabular-nums'] } });
