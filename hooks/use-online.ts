import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Há ligação à internet? (Na web, pelo que o browser sabe: pode dizer "sim" numa rede sem saída,
 * por isso quem usa a voz também deve tratar o erro de rede.) Na app nativa devolve sempre `true`.
 */

const isWeb = Platform.OS === 'web' && typeof window !== 'undefined';

function subscribe(callback: () => void) {
  if (!isWeb) return () => {};
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

const getOnline = () => (isWeb ? navigator.onLine !== false : true);

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, getOnline, () => true);
}

export const isOnlineNow = getOnline;
