import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { Button } from './Button';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface EmptyStateProps {
  icon: IconName;
  title: string;
  message?: string;
  /** Próximo passo óbvio (ex.: "Criar carrinho"). */
  action?: { label: string; onPress: () => void; icon?: IconName };
  style?: StyleProp<ViewStyle>;
}

/** Ecrã ou lista sem dados: explica o que aparece aqui e qual é o próximo passo. */
export function EmptyState({ icon, title, message, action, style }: EmptyStateProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.container, style]}>
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={36} color={theme.colors.primary} />
      </View>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {action ? (
        <Button title={action.label} icon={action.icon} onPress={action.onPress} block={false} style={styles.button} />
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    container: { alignItems: 'center', paddingVertical: t.space.xxl, paddingHorizontal: t.space.lg, gap: t.space.xs },
    iconCircle: {
      width: 80,
      height: 80,
      borderRadius: 40,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.primarySoft,
      marginBottom: t.space.xs,
    },
    title: { ...t.type.subtitle, color: t.colors.text, textAlign: 'center' },
    message: { ...t.type.body, color: t.colors.textMuted, textAlign: 'center', maxWidth: 340 },
    button: { marginTop: t.space.md, paddingHorizontal: t.space.xl },
  });
