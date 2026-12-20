import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';

interface CardProps {
  children: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  /** `none` para listas (as linhas trazem o seu próprio espaçamento). */
  padding?: 'none' | 'md' | 'lg';
  /** Destaque com a cor de marca suave (ex.: carrinho em curso). */
  tone?: 'default' | 'primary';
  style?: StyleProp<ViewStyle>;
}

/** Superfície branca (ou escura no modo escuro) com cantos arredondados: agrupa conteúdo relacionado. */
export function Card({
  children,
  onPress,
  onLongPress,
  accessibilityLabel,
  padding = 'md',
  tone = 'default',
  style,
}: CardProps) {
  const styles = useThemedStyles(makeStyles);
  const base = [styles.card, styles[padding], tone === 'primary' && styles.primary, style];

  if (!onPress && !onLongPress) return <View style={base}>{children}</View>;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [...base, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      backgroundColor: t.colors.surface,
      borderRadius: t.radius.lg,
      borderWidth: t.scheme === 'dark' ? StyleSheet.hairlineWidth : 0,
      borderColor: t.colors.border,
      overflow: 'hidden',
      ...t.shadow.card,
    },
    none: {},
    md: { padding: t.space.md, gap: t.space.sm },
    lg: { padding: t.space.lg, gap: t.space.md },
    primary: { backgroundColor: t.colors.primarySoft, borderWidth: 0, boxShadow: 'none' },
    pressed: { backgroundColor: t.colors.surfacePressed },
  });
