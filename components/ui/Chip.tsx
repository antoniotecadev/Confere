import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface ChipProps {
  label: string;
  onPress?: () => void;
  selected?: boolean;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}

/** Opção curta tocável (filtros, sugestões rápidas de produtos). 44 px de altura. */
export function Chip({ label, onPress, selected = false, icon, style }: ChipProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = selected ? theme.colors.onPrimary : theme.colors.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.chip, selected && styles.selected, pressed && styles.pressed, style]}
    >
      {icon ? <Ionicons name={icon} size={18} color={selected ? color : theme.colors.primary} /> : null}
      <Text style={[styles.label, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    chip: {
      minHeight: t.size.touch,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: t.space.md,
      borderRadius: t.radius.pill,
      borderWidth: 1,
      borderColor: t.colors.border,
      backgroundColor: t.colors.surface,
    },
    selected: { backgroundColor: t.colors.primary, borderColor: t.colors.primary },
    pressed: { opacity: 0.75 },
    label: { ...t.type.footnote, fontWeight: '600' },
  });
