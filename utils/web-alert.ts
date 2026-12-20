import { Alert, type AlertOptions } from 'react-native';

type AlertButtons = NonNullable<Parameters<typeof Alert.alert>[2]>;

/**
 * No react-native-web, `Alert.alert` não faz nada (é um método vazio), o que deixaria
 * todas as confirmações e mensagens de erro da app invisíveis na versão web.
 * `installWebAlert()` substitui-o por uma fila consumida pelo <WebAlertHost />.
 */

export interface WebAlertRequest {
  id: number;
  title: string;
  message?: string;
  buttons: AlertButtons;
  options?: AlertOptions;
}

let queue: WebAlertRequest[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function subscribeWebAlerts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getWebAlerts() {
  return queue;
}

export function dismissWebAlert(id: number) {
  queue = queue.filter((alert) => alert.id !== id);
  emit();
}

let installed = false;

export function installWebAlert() {
  if (installed) return;
  installed = true;

  Alert.alert = (title, message, buttons, options) => {
    queue = [
      ...queue,
      {
        id: nextId++,
        title: title ?? '',
        message: message ?? undefined,
        buttons: buttons?.length ? buttons : [{ text: 'OK' }],
        options,
      },
    ];
    emit();
  };
}
