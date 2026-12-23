import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { LOW_BALANCE, purchasesLabel } from '@/constants/credits';
import type { Theme } from '@/constants/theme';
import { useAccess } from '@/hooks/use-access';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { ROUTES } from '@/utils/routes';

/**
 * Saldo de compras: quantas idas ao supermercado ainda tem, aviso quando está a acabar e
 * carregamento em validação. Não mostra nada a quem tem o antigo plano ilimitado.
 */
export function AccessBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const access = useAccess();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  if (!access || (access.mode === 'unlimited' && !access.suspended)) return null;

  const { remaining, pendingPayment, suspended } = access;
  const content = suspended
    ? {
        icon: 'ban-outline' as const,
        title: 'Conta suspensa',
        body: suspended.reason ? `Motivo: ${suspended.reason}` : 'Fala connosco para saberes mais.',
        tone: 'warning' as const,
      }
    : pendingPayment
    ? {
        icon: 'time-outline' as const,
        title: `Carregamento em validação${remaining > 0 ? ` · tens ${purchasesLabel(remaining)}` : ''}`,
        body: pendingPayment.compras
          ? `Pediste ${purchasesLabel(pendingPayment.compras)}. Avisamos-te quando estiverem no saldo.`
          : 'Avisamos-te quando estiver confirmado.',
        tone: 'info' as const,
      }
    : remaining === 0
      ? {
          icon: 'cart-outline' as const,
          title: 'Sem compras disponíveis',
          body: 'Carrega compras para a próxima ida ao supermercado.',
          tone: 'warning' as const,
        }
      : {
          icon: 'wallet-outline' as const,
          title: remaining <= LOW_BALANCE ? `Só te ${remaining === 1 ? 'fica' : 'ficam'} ${purchasesLabel(remaining)}` : `Tens ${purchasesLabel(remaining)}`,
          body:
            remaining <= LOW_BALANCE
              ? 'Carrega antes da próxima ida ao supermercado.'
              : 'Cada ida ao supermercado usa 1 compra.',
          tone: remaining <= LOW_BALANCE ? ('warning' as const) : ('info' as const),
        };

  const warning = content.tone === 'warning';
  const color = warning ? theme.colors.warning : theme.colors.primary;

  return (
    <Pressable
      onPress={() => router.push(ROUTES.premium as never)}
      accessibilityRole="button"
      accessibilityLabel={`${content.title}. ${content.body} Ver as minhas compras`}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: warning ? theme.colors.warningSoft : theme.colors.primarySoft },
        pressed && styles.pressed,
        style,
      ]}
    >
      <Ionicons name={content.icon} size={24} color={color} />
      <View style={styles.texts}>
        <Text style={[styles.title, { color }]}>{content.title}</Text>
        <Text style={styles.body}>{content.body}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={color} />
    </Pressable>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.md,
      borderRadius: t.radius.lg,
      minHeight: t.size.touch,
    },
    pressed: { opacity: 0.85 },
    texts: { flex: 1, gap: 2 },
    title: { ...t.type.bodyStrong },
    body: { ...t.type.footnote, color: t.colors.textMuted },
  });
