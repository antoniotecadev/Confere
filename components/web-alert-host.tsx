import { useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, type AlertButton } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';
import { dismissWebAlert, getWebAlerts, subscribeWebAlerts } from '@/utils/web-alert';

const EMPTY: never[] = [];

/**
 * Mostra, um de cada vez, os alertas pedidos via `Alert.alert` na versão web.
 * Reservado a confirmações (sobretudo destrutivas); mensagens de sucesso usam `showToast`.
 */
export function WebAlertHost() {
  const queue = useSyncExternalStore(subscribeWebAlerts, getWebAlerts, () => EMPTY);
  const styles = useThemedStyles(makeStyles);
  const current = queue[0];
  if (!current) return null;

  const press = (button: AlertButton) => {
    dismissWebAlert(current.id);
    button.onPress?.();
  };

  // Tocar fora / tecla Esc: equivale ao botão "cancelar", se existir
  const dismiss = () => {
    const cancel = current.buttons.find((b) => b.style === 'cancel');
    if (cancel) return press(cancel);
    if (current.options?.cancelable) {
      dismissWebAlert(current.id);
      current.options.onDismiss?.();
    }
  };

  // Com 3 ou mais botões (ou textos longos), ficam empilhados a toda a largura
  const stacked =
    current.buttons.length > 2 || current.buttons.some((button) => (button.text ?? '').length > 14);

  return (
    <Modal transparent visible animationType="fade" onRequestClose={dismiss}>
      <Pressable style={styles.backdrop} onPress={dismiss} accessibilityLabel="Fechar">
        <Pressable style={styles.dialog} onPress={() => {}} accessibilityRole="alert">
          <Text style={styles.title}>{current.title}</Text>
          {current.message ? <Text style={styles.message}>{current.message}</Text> : null}
          <View style={[styles.buttons, stacked && styles.buttonsStacked]}>
            {current.buttons.map((button, index) => {
              const destructive = button.style === 'destructive';
              const cancel = button.style === 'cancel';
              // O botão principal é o último que não é "cancelar" (convenção do iOS/Android)
              const primary = !cancel && !destructive && index === current.buttons.length - 1;
              return (
                <Pressable
                  key={`${button.text}-${index}`}
                  onPress={() => press(button)}
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.button,
                    !stacked && styles.buttonInline,
                    primary && styles.buttonPrimary,
                    destructive && styles.buttonDestructive,
                    pressed && styles.buttonPressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.buttonText,
                      primary && styles.buttonTextPrimary,
                      destructive && styles.buttonTextPrimary,
                    ]}
                    numberOfLines={2}
                  >
                    {button.text ?? 'OK'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: t.colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      padding: t.space.xl,
    },
    dialog: {
      width: '100%',
      maxWidth: 380,
      backgroundColor: t.colors.surface,
      borderRadius: t.radius.xl,
      padding: t.space.xl,
      gap: t.space.xs,
      ...t.shadow.raised,
    },
    title: { ...t.type.subtitle, color: t.colors.text },
    message: { ...t.type.body, color: t.colors.textMuted },
    buttons: { flexDirection: 'row', gap: t.space.xs, marginTop: t.space.md },
    buttonsStacked: { flexDirection: 'column-reverse' },
    button: {
      minHeight: t.size.touch + 4,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: t.space.md,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surfaceMuted,
    },
    buttonInline: { flex: 1 },
    buttonPrimary: { backgroundColor: t.colors.primary },
    buttonDestructive: { backgroundColor: t.colors.danger },
    buttonPressed: { opacity: 0.8 },
    buttonText: { ...t.type.bodyStrong, color: t.colors.text, textAlign: 'center' },
    buttonTextPrimary: { color: t.colors.onPrimary },
  });
