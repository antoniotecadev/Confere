import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getWebPushState, subscribeWebPush, type WebPushState } from '@/services/WebPush';

/**
 * Estado das notificações na versão web. `null` enquanto se verifica.
 * Volta a verificar ao regressar à app (a pessoa pode ter mudado a autorização no browser).
 */
export function useWebPushState(): [WebPushState | null, () => void] {
  const [state, setState] = useState<WebPushState | null>(null);
  const refresh = useCallback(() => {
    void getWebPushState().then(setState);
  }, []);

  useEffect(() => {
    refresh();
    const unsubscribe = subscribeWebPush(refresh);
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
    });
    return () => {
      unsubscribe();
      appState.remove();
    };
  }, [refresh]);

  return [state, refresh];
}
