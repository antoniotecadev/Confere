import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { isStandalone } from '@/utils/browser';

/**
 * Primeiro ecrã da versão web: convida a instalar o Confere no ecrã principal antes de começar.
 * Guarda a escolha ('browser' = decidiu continuar no browser; 'installed' = instalou por aqui).
 * Na app instalada (aberta pelo ícone) e na app nativa nunca aparece.
 */
const KEY = '@confere:installGate';

type Choice = 'browser' | 'installed';

let choice: Choice | null | undefined; // undefined = ainda não lido
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function subscribeInstallGate(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const applies = () => Platform.OS === 'web' && typeof window !== 'undefined' && !isStandalone();

/** `true` = mostrar o ecrã; `false` = não; `null` = ainda a ler. */
export function getInstallGateVisible(): boolean | null {
  if (!applies()) return false;
  if (choice === undefined) return null;
  return choice === null;
}

export function loadInstallGate(): void {
  if (!applies() || choice !== undefined) return;
  AsyncStorage.getItem(KEY)
    .then((value) => (value === 'browser' || value === 'installed' ? value : null))
    .catch(() => null)
    .then((value) => {
      choice = value;
      emit();
    });
}

export function closeInstallGate(value: Choice): void {
  choice = value;
  emit();
  void AsyncStorage.setItem(KEY, value).catch(() => {});
}
