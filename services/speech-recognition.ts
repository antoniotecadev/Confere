/**
 * Reconhecimento de voz (expo-speech-recognition), carregado só onde existe.
 *
 * O Expo Go não traz o módulo nativo: importá-lo directamente fechava a app ao arrancar. Aí
 * usa-se um substituto que diz "não disponível", e os botões do microfone não aparecem.
 */
import type * as SpeechRecognition from 'expo-speech-recognition';

import { IN_EXPO_GO } from '@/utils/expo-go';

type Module = typeof SpeechRecognition;

function load(): Module | null {
  if (IN_EXPO_GO) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-speech-recognition') as Module;
  } catch {
    return null;
  }
}

const loaded = load();

const unavailable = {
  isRecognitionAvailable: () => false,
  start: () => {},
  stop: () => {},
  abort: () => {},
  requestPermissionsAsync: async () => ({ granted: false, canAskAgain: false, expires: 'never', status: 'denied' }),
} as unknown as Module['ExpoSpeechRecognitionModule'];

export const ExpoSpeechRecognitionModule: Module['ExpoSpeechRecognitionModule'] =
  loaded?.ExpoSpeechRecognitionModule ?? unavailable;

export const useSpeechRecognitionEvent: Module['useSpeechRecognitionEvent'] =
  loaded?.useSpeechRecognitionEvent ?? (() => {});

export type { ExpoSpeechRecognitionErrorCode } from 'expo-speech-recognition';
