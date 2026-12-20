import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';

interface SegmentedControlProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** Escolha entre 2 a 4 vistas do mesmo conteúdo (ex.: "Semana / Mês / Ano"). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  style,
}: SegmentedControlProps<T>) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.track, style]} accessibilityRole="tablist" accessibilityLabel={accessibilityLabel}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={[styles.segment, selected && styles.selected]}
          >
            <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    track: {
      flexDirection: 'row',
      padding: 3,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surfaceMuted,
    },
    segment: {
      flex: 1,
      minHeight: t.size.touch,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: t.radius.md - 3,
      paddingHorizontal: t.space.xs,
    },
    // No modo escuro, o segmento escolhido tem de ficar mais claro do que o fundo, não mais escuro
    selected: { backgroundColor: t.scheme === 'dark' ? '#3A414D' : t.colors.surface, ...t.shadow.card },
    label: { ...t.type.footnote, fontWeight: '600', color: t.colors.textMuted },
    labelSelected: { color: t.colors.text },
  });
