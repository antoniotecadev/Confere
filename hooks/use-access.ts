import { useSyncExternalStore } from 'react';

import { PremiumService, type Access } from '@/services/PremiumService';

const subscribe = (listener: () => void) => PremiumService.subscribe(listener);
const getSnapshot = () => PremiumService.peekAccess();
const getServerSnapshot = () => null;

/**
 * Acesso actual (Premium / teste grátis / expirado). `null` enquanto ainda não foi calculado.
 * O cálculo é pedido pelo layout raiz ao abrir a app e quando ela volta ao primeiro plano.
 */
export function useAccess(): Access | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
