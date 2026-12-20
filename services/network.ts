import NetInfo from '@react-native-community/netinfo';
import { Platform } from 'react-native';

/**
 * Há ligação à internet? Só responde `false` quando há certeza de estar offline.
 *
 * Na web, o NetInfo devolve `isInternetReachable: null` enquanto faz a sua verificação
 * (um HEAD a "/" que pode falhar atrás de proxies), o que antes era tratado como "offline".
 */
export async function isOnline(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  }
  try {
    const state = await NetInfo.fetch();
    return state.isConnected !== false && state.isInternetReachable !== false;
  } catch {
    return true;
  }
}

/** Rejeita se a promessa não terminar a tempo (o Firebase RTDB pode esperar indefinidamente offline). */
export function withTimeout<T>(promise: Promise<T>, ms: number, label = 'operação'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Tempo esgotado: ${label}`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}
