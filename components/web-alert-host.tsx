import { useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, type AlertButton } from 'react-native';

import { dismissWebAlert, getWebAlerts, subscribeWebAlerts } from '@/utils/web-alert';

const EMPTY: never[] = [];

/** Mostra, um de cada vez, os alertas pedidos via `Alert.alert` na versão web. */
export function WebAlertHost() {
  const queue = useSyncExternalStore(subscribeWebAlerts, getWebAlerts, () => EMPTY);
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

  const stacked = current.buttons.length > 2;

  return (
    <Modal transparent visible animationType="fade" onRequestClose={dismiss}>
      <Pressable style={styles.backdrop} onPress={dismiss}>
        <Pressable style={styles.dialog} onPress={() => {}} accessibilityRole="alert">
          <Text style={styles.title}>{current.title}</Text>
          {current.message ? <Text style={styles.message}>{current.message}</Text> : null}
          <View style={[styles.buttons, stacked && styles.buttonsStacked]}>
            {current.buttons.map((button, index) => (
              <Pressable
                key={`${button.text}-${index}`}
                onPress={() => press(button)}
                style={({ hovered }: { hovered?: boolean }) => [
                  styles.button,
                  stacked && styles.buttonStacked,
                  hovered && styles.buttonHovered,
                ]}
              >
                <Text
                  style={[
                    styles.buttonText,
                    button.style === 'cancel' && styles.buttonTextCancel,
                    button.style === 'destructive' && styles.buttonTextDestructive,
                  ]}
                >
                  {button.text ?? 'OK'}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  dialog: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  title: { fontSize: 18, fontWeight: '700', color: '#212121', marginBottom: 8 },
  message: { fontSize: 15, lineHeight: 21, color: '#424242', marginBottom: 12 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' },
  buttonsStacked: { flexDirection: 'column', alignItems: 'stretch' },
  button: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 8 },
  buttonStacked: { alignItems: 'flex-end' },
  buttonHovered: { backgroundColor: '#F2F2F2' },
  buttonText: { fontSize: 15, fontWeight: '600', color: '#2196F3' },
  buttonTextCancel: { color: '#616161' },
  buttonTextDestructive: { color: '#D32F2F' },
});
