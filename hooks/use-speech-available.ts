import { ExpoSpeechRecognitionModule } from '@/services/speech-recognition';
import { useSyncExternalStore } from 'react';

let cached: boolean | undefined;

function isAvailable(): boolean {
  if (cached === undefined) {
    try {
      cached = ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      cached = false;
    }
  }
  return cached;
}

const subscribe = () => () => {};

/**
 * Indica se o reconhecimento de voz está disponível neste dispositivo/browser.
 * Na web depende da Web Speech API (Chrome, Edge, Safari; o Firefox não suporta).
 * Na renderização estática devolve `false`, para não haver diferenças na hidratação.
 */
export function useSpeechAvailable(): boolean {
  return useSyncExternalStore(subscribe, isAvailable, () => false);
}
