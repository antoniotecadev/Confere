import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';

interface SectionHeaderProps {
  title: string;
  /** Ligação à direita (ex.: "Ver tudo"). */
  action?: { label: string; onPress: () => void };
  style?: StyleProp<ViewStyle>;
}

/** Título de secção dentro de um ecrã, com acção opcional à direita. */
export function SectionHeader({ title, action, style }: SectionHeaderProps) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.row, style]}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {action ? (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="button"
          hitSlop={8}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          <Text style={styles.actionText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: t.size.touch },
    title: { ...t.type.subtitle, color: t.colors.text, flex: 1 },
    action: { minHeight: t.size.touch, justifyContent: 'center', paddingHorizontal: t.space.xs },
    pressed: { opacity: 0.6 },
    actionText: { ...t.type.bodyStrong, color: t.colors.primary },
  });
