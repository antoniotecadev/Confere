import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface ListItemProps {
  title: string;
  subtitle?: string;
  /** Ícone num círculo suave à esquerda, ou um elemento próprio (ex.: logótipo). */
  icon?: IconName;
  leading?: ReactNode;
  /** Valor à direita (ex.: "2 500 Kz") ou um elemento próprio. */
  trailing?: ReactNode;
  /** Seta à direita: mostra que o toque abre outro ecrã (padrão quando há `onPress`). */
  chevron?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Acção perigosa (ex.: "Apagar dados"): texto e ícone a vermelho. */
  destructive?: boolean;
  /** Linha divisória por baixo (desligar na última linha do grupo). */
  divider?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}

/** Linha de lista com pelo menos 56 px de altura: o toque abrange a linha inteira. */
export function ListItem({
  title,
  subtitle,
  icon,
  leading,
  trailing,
  chevron,
  onPress,
  onLongPress,
  destructive = false,
  divider = false,
  accessibilityHint,
  style,
}: ListItemProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = destructive ? theme.colors.danger : theme.colors.text;
  const showChevron = chevron ?? (!!onPress && !destructive);
  const interactive = !!onPress || !!onLongPress;

  const content = (
    <>
      {leading ??
        (icon ? (
          <View style={[styles.iconCircle, destructive && styles.iconCircleDanger]}>
            <Ionicons name={icon} size={20} color={destructive ? theme.colors.danger : theme.colors.primary} />
          </View>
        ) : null)}
      <View style={styles.texts}>
        <Text style={[styles.title, { color }]} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {typeof trailing === 'string' ? (
        <Text style={styles.trailingText}>{trailing}</Text>
      ) : trailing ? (
        <View style={styles.trailing}>{trailing}</View>
      ) : null}
      {showChevron ? <Ionicons name="chevron-forward" size={20} color={theme.colors.textSubtle} /> : null}
    </>
  );

  const rowStyle = [styles.row, divider && styles.divider, style];

  if (!interactive) return <View style={rowStyle}>{content}</View>;

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [...rowStyle, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      paddingHorizontal: t.space.md,
      paddingVertical: t.space.sm,
      backgroundColor: t.colors.surface,
    },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.divider },
    pressed: { backgroundColor: t.colors.surfacePressed },
    iconCircle: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.primarySoft,
    },
    iconCircleDanger: { backgroundColor: t.colors.dangerSoft },
    texts: { flex: 1, gap: 2 },
    title: { ...t.type.body },
    subtitle: { ...t.type.footnote, color: t.colors.textMuted },
    trailing: { alignItems: 'flex-end', justifyContent: 'center' },
    trailingText: { ...t.type.body, color: t.colors.textMuted, fontVariant: ['tabular-nums'] },
  });
