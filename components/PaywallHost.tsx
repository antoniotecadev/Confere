import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { PRICE_PER_PURCHASE } from '@/constants/credits';
import type { Theme } from '@/constants/theme';
import { useAccess } from '@/hooks/use-access';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { getPaywallReason, hidePaywall, subscribePaywall } from '@/utils/paywall';
import { formatKz } from '@/utils/price';
import { ROUTES } from '@/utils/routes';

/**
 * Folha mostrada quando não dá para mexer num carrinho:
 *  - sem compras disponíveis para começar uma nova (com o atalho para carregar);
 *  - a compra deste carrinho já fechou (24 h depois do 1.º produto): fica no histórico.
 */
export function PaywallHost() {
  const reason = useSyncExternalStore(subscribePaywall, getPaywallReason, () => null);
  const access = useAccess();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const pending = !!access?.pendingPayment;

  // Carregaram entretanto (ex.: o admin aprovou): a folha fecha-se e basta tocar outra vez
  useEffect(() => {
    if (reason === 'empty' && access?.canStart) hidePaywall();
  }, [reason, access?.canStart]);

  const go = (href: string) => {
    hidePaywall();
    router.push(href as never);
  };

  const closed = reason === 'closed';
  const content = closed
    ? {
        icon: 'lock-closed-outline' as const,
        title: 'Esta compra já fechou',
        body: 'Cada compra fica aberta 24 horas depois do 1.º produto. Este carrinho fica no histórico: podes vê-lo, conferi-lo e partilhá-lo. Para uma nova ida ao supermercado, cria um carrinho novo.',
      }
    : pending
      ? {
          icon: 'time-outline' as const,
          title: 'Carregamento em validação',
          body: 'Recebemos o teu pedido. Assim que o pagamento for confirmado, as compras aparecem no teu saldo. Normalmente demora poucas horas.',
        }
      : {
          icon: 'cart-outline' as const,
          title: 'Sem compras disponíveis',
          body: `Cada ida ao supermercado usa 1 compra (${formatKz(PRICE_PER_PURCHASE)}). Continuas a ver os teus carrinhos, o histórico e as estatísticas.`,
        };

  return (
    <Sheet visible={reason !== null} onClose={hidePaywall}>
      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <Ionicons name={content.icon} size={32} color={theme.colors.primary} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {content.title}
        </Text>
        <Text style={styles.body}>{content.body}</Text>
      </View>
      <View style={styles.actions}>
        {closed ? (
          <Button title="Nova compra" icon="add" onPress={() => go(ROUTES.newCart)} />
        ) : pending ? (
          <Button title="Ver as minhas compras" icon="wallet-outline" onPress={() => go(ROUTES.premium)} />
        ) : (
          <Button title="Carregar compras" icon="add-circle-outline" onPress={() => go(ROUTES.premium)} />
        )}
        {!closed ? (
          <Button title="Falar connosco" variant="secondary" icon="chatbubble-ellipses-outline" onPress={() => go(ROUTES.contact)} />
        ) : null}
        <Button title={closed ? 'Fechar' : 'Agora não'} variant="ghost" onPress={hidePaywall} />
      </View>
    </Sheet>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    content: { alignItems: 'center', paddingTop: t.space.xs, paddingBottom: t.space.lg },
    iconCircle: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: t.colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: t.space.md,
    },
    title: { ...t.type.title, color: t.colors.text, textAlign: 'center' },
    body: { ...t.type.body, color: t.colors.textMuted, textAlign: 'center', marginTop: t.space.xs },
    actions: { gap: t.space.xs },
  });
