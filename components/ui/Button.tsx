import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerGhost';
type IconName = ComponentProps<typeof Ionicons>['name'];

export interface ButtonProps {
  title: string;
  onPress?: () => void;
  variant?: Variant;
  size?: 'large' | 'small';
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  disabled?: boolean;
  /** Ocupa a largura toda (padrão nos botões grandes). */
  block?: boolean;
  haptic?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'large',
  icon,
  iconRight,
  loading = false,
  disabled = false,
  block = size === 'large',
  haptic = variant === 'primary',
  accessibilityHint,
  style,
}: ButtonProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const inactive = disabled || loading;
  const fg = foreground(theme, variant);

  const handlePress = () => {
    if (inactive) return;
    if (haptic && Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onPress?.();
  };

  return (
    <Pressable
      onPress={handlePress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        size === 'small' ? styles.small : styles.large,
        block && styles.block,
        styles[variant],
        pressed && !inactive && styles[`${variant}Pressed`],
        inactive && styles.disabled,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={size === 'small' ? 18 : 20} color={fg} />}
          <Text style={[styles.label, size === 'small' && styles.labelSmall, { color: fg }]} numberOfLines={1}>
            {title}
          </Text>
          {iconRight && <Ionicons name={iconRight} size={size === 'small' ? 18 : 20} color={fg} />}
        </>
      )}
    </Pressable>
  );
}

function foreground(t: Theme, variant: Variant) {
  switch (variant) {
    case 'primary':
    case 'danger':
      return t.colors.onPrimary;
    case 'secondary':
    case 'ghost':
      return t.colors.primary;
    case 'dangerGhost':
      return t.colors.danger;
  }
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    base: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: t.space.xs,
      borderRadius: t.radius.md,
    },
    large: { minHeight: t.size.button, paddingHorizontal: t.space.lg },
    small: { minHeight: t.size.buttonSmall, paddingHorizontal: t.space.md, borderRadius: t.radius.sm },
    block: { alignSelf: 'stretch' },
    label: { ...t.type.bodyStrong },
    labelSmall: { ...t.type.footnote, fontWeight: '600' },
    disabled: { opacity: 0.5 },

    primary: { backgroundColor: t.colors.primary },
    primaryPressed: { backgroundColor: t.colors.primaryPressed },
    secondary: { backgroundColor: t.colors.primarySoft },
    secondaryPressed: { opacity: 0.8 },
    ghost: { backgroundColor: 'transparent' },
    ghostPressed: { backgroundColor: t.colors.surfacePressed },
    danger: { backgroundColor: t.colors.danger },
    dangerPressed: { opacity: 0.85 },
    dangerGhost: { backgroundColor: 'transparent' },
    dangerGhostPressed: { backgroundColor: t.colors.dangerSoft },
  });
