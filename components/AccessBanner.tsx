import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useAccess } from '@/hooks/use-access';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { ROUTES } from '@/utils/routes';

/**
 * Cartão com o estado do acesso: dias de teste grátis que faltam, teste terminado ou pagamento em validação.
 * Não mostra nada a quem já é Premium.
 */
export function AccessBanner({ style }: { style?: StyleProp<ViewStyle> }) {
  const access = useAccess();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  if (!access || access.state === 'premium') return null;

  const pending = access.paymentStatus === 'pending';
  const expired = access.state === 'expired';
  const days = access.trialDaysLeft;

  const content = pending
    ? {
        icon: 'time-outline' as const,
        title: 'Pagamento em validação',
        body: 'Avisamos-te assim que o Premium estiver activo.',
        tone: 'info' as const,
      }
    : expired
      ? {
          icon: 'lock-closed-outline' as const,
          title: 'O teu teste grátis terminou',
          body: 'Activa o Premium para criar carrinhos e adicionar produtos.',
          tone: 'warning' as const,
        }
      : {
          icon: 'gift-outline' as const,
          title: days <= 1 ? 'Último dia de teste grátis' : `Teste grátis: faltam ${days} dias`,
          body: 'Tens acesso a tudo. Depois, activa o Premium para continuar a criar carrinhos.',
          tone: days <= 2 ? ('warning' as const) : ('info' as const),
        };

  const warning = content.tone === 'warning';
  const color = warning ? theme.colors.warning : theme.colors.primary;

  return (
    <Pressable
      onPress={() => router.push(ROUTES.premium as never)}
      accessibilityRole="button"
      accessibilityLabel={`${content.title}. ${content.body} Ver Premium`}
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
