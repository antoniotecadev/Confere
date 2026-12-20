import { Platform } from 'react-native';

import { isIOSWeb, isStandalone } from '@/utils/browser';

/**
 * Instalar a versão web como app (no ecrã principal).
 *
 * O Chrome do Android (e o do computador) avisa que a página pode ser instalada com o evento
 * `beforeinstallprompt`: guardamo-lo para mostrar o nosso botão "Instalar". O iPhone não tem este
 * evento; aí mostramos os passos.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallState =
  /** App nativa, renderização estática, ou já está instalada. */
  | 'hidden'
  /** O browser deixa instalar com um toque. */
  | 'prompt'
  /** É preciso seguir os passos no menu do browser. */
  | 'manual';

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Em vez da barra do Chrome, mostramos o nosso cartão
    event.preventDefault();
    deferred = event as InstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    emit();
  });
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInstallState(): InstallState {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'hidden';
  if (installed || isStandalone()) return 'hidden';
  // O iPhone não tem instalação directa (só pelos passos do Partilhar)
  return deferred && !isIOSWeb() ? 'prompt' : 'manual';
}

/** Abre a janela de instalação do browser. Devolve `true` se a pessoa aceitou. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred;
  if (!event) return false;
  deferred = null;
  await event.prompt();
  const { outcome } = await event.userChoice;
  if (outcome === 'accepted') installed = true;
  emit();
  return outcome === 'accepted';
}
