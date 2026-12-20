import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';

type Tone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger';

interface BadgeProps {
  label: string;
  tone?: Tone;
  style?: StyleProp<ViewStyle>;
}

const palette = (t: Theme, tone: Tone) =>
  ({
    neutral: [t.colors.surfaceMuted, t.colors.textMuted],
    primary: [t.colors.primarySoft, t.colors.primary],
    success: [t.colors.successSoft, t.colors.success],
    warning: [t.colors.warningSoft, t.colors.warning],
    danger: [t.colors.dangerSoft, t.colors.danger],
  })[tone];

/** Etiqueta pequena de estado (ex.: "Em curso", "Conferido", "Pendente"). Não é tocável. */
export function Badge({ label, tone = 'neutral', style }: BadgeProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [background, color] = palette(theme, tone);
  return (
    <View style={[styles.badge, { backgroundColor: background }, style]}>
      <Text style={[styles.label, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    badge: { alignSelf: 'flex-start', paddingHorizontal: t.space.xs, paddingVertical: 3, borderRadius: t.radius.pill },
    label: { ...t.type.caption, fontWeight: '600' },
  });
