import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useInstallState } from '@/components/InstallApp';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { useWebPushState } from '@/hooks/use-web-push';
import { enableWebPush } from '@/services/WebPush';
import { showToast } from '@/utils/toast';

const DISMISS_KEY = '@confere:notificationsCardDismissedAt';
/** "Agora não" esconde o cartão durante este tempo (continua nas Definições). */
const DISMISS_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Convite no Início para ligar as notificações (versão web). Só na app já instalada no ecrã
 * principal: no browser o cartão de instalar vem primeiro, e no iPhone só instalada é que funciona.
 */
export function NotificationsCard() {
  const installState = useInstallState();
  const [pushState] = useWebPushState();
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);

  const eligible = installState === 'hidden' && pushState === 'off';

  useEffect(() => {
    if (!eligible) return;
    void AsyncStorage.getItem(DISMISS_KEY)
      .then((value) => setDismissed(!!value && Date.now() - Number(value) < DISMISS_MS))
      .catch(() => setDismissed(false));
  }, [eligible]);

  if (!eligible || dismissed) return null;

  const enable = async () => {
    if (busy) return;
    setBusy(true);
    // O pedido de autorização tem de ser o primeiro passo depois do toque (iPhone)
    const result = await enableWebPush();
    setBusy(false);
    if (result.ok) showToast('Notificações ligadas', { tone: 'success' });
    else if (result.message) showToast(result.message, { tone: 'danger' });
  };

  const dismiss = () => {
    setDismissed(true);
    void AsyncStorage.setItem(DISMISS_KEY, String(Date.now())).catch(() => {});
    showToast('Podes ligá-las em Definições.');
  };

  return (
    <View style={styles.card}>
      <Pressable
        onPress={enable}
        accessibilityRole="button"
        accessibilityLabel="Ligar as notificações: lembretes dos dias de compras e avisos dos carregamentos"
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <View style={styles.icon}>
          {busy ? (
            <ActivityIndicator color={theme.colors.onPrimary} />
          ) : (
            <Ionicons name="notifications-outline" size={22} color={theme.colors.onPrimary} />
          )}
        </View>
        <View style={styles.texts}>
          <Text style={styles.title}>Liga as notificações</Text>
          <Text style={styles.body}>Lembramos-te dos dias de compras e avisamos quando as compras forem carregadas.</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={theme.colors.primary} />
      </Pressable>
      <Pressable
        onPress={dismiss}
        accessibilityRole="button"
        accessibilityLabel="Agora não"
        hitSlop={6}
        style={({ pressed }) => [styles.close, pressed && styles.pressed]}
      >
        <Ionicons name="close" size={18} color={theme.colors.textMuted} />
      </Pressable>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.primarySoft,
      borderWidth: 1,
      borderColor: t.colors.primary,
      overflow: 'hidden',
    },
    main: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.md,
      paddingRight: t.space.xs,
      minHeight: t.size.touch,
    },
    pressed: { opacity: 0.8 },
    icon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: t.colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    texts: { flex: 1, gap: 2 },
    title: { ...t.type.bodyStrong, color: t.colors.primary },
    body: { ...t.type.footnote, color: t.colors.textMuted },
    close: { width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' },
  });
