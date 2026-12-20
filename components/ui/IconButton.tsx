import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface IconButtonProps {
  icon: IconName;
  /** Obrigatório: é o que o leitor de ecrã diz (o botão não tem texto). */
  label: string;
  onPress?: () => void;
  variant?: 'plain' | 'tinted' | 'filled';
  color?: string;
  size?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Botão só com ícone, com área de toque de 44 px. */
export function IconButton({
  icon,
  label,
  onPress,
  variant = 'plain',
  color,
  size = 24,
  disabled,
  style,
}: IconButtonProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const fg = color ?? (variant === 'filled' ? theme.colors.onPrimary : variant === 'tinted' ? theme.colors.primary : theme.colors.text);

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        styles.base,
        styles[variant],
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Ionicons name={icon} size={size} color={fg} />
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    base: {
      width: t.size.touch,
      height: t.size.touch,
      borderRadius: t.size.touch / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    plain: {},
    tinted: { backgroundColor: t.colors.primarySoft },
    filled: { backgroundColor: t.colors.primary },
    pressed: { opacity: 0.6 },
    disabled: { opacity: 0.4 },
  });
