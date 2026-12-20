import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import type { Theme } from '@/constants/theme';
import { useAccess } from '@/hooks/use-access';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { ROUTES } from '@/utils/routes';
import { hidePaywall, isPaywallVisible, subscribePaywall } from '@/utils/paywall';

/** Folha mostrada quando alguém sem Premium (e com o teste grátis terminado) tenta criar ou editar. */
export function PaywallHost() {
  const visible = useSyncExternalStore(subscribePaywall, isPaywallVisible, () => false);
  const access = useAccess();
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const pending = access?.paymentStatus === 'pending';

  const go = (href: string) => {
    hidePaywall();
    router.push(href as never);
  };

  return (
    <Sheet visible={visible} onClose={hidePaywall}>
      <View style={styles.content}>
        <View style={styles.iconCircle}>
          <Ionicons name={pending ? 'time-outline' : 'star'} size={32} color={theme.colors.primary} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          {pending ? 'Pagamento em validação' : 'O teu teste grátis terminou'}
        </Text>
        <Text style={styles.body}>
          {pending
            ? 'Recebemos o teu comprovativo. Assim que for validado, podes voltar a criar carrinhos. Normalmente demora poucas horas.'
            : 'Continuas a ver os teus carrinhos, o histórico e as estatísticas. Para criar carrinhos e adicionar produtos, activa o Premium.'}
        </Text>
      </View>
      <View style={styles.actions}>
        {!pending && <Button title="Activar Premium" icon="star" onPress={() => go(ROUTES.premium)} />}
        <Button
          title="Falar connosco"
          variant={pending ? 'primary' : 'secondary'}
          icon="chatbubble-ellipses-outline"
          onPress={() => go(ROUTES.contact)}
        />
        <Button title="Agora não" variant="ghost" onPress={hidePaywall} />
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
