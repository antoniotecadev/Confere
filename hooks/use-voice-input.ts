import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
  type ExpoSpeechRecognitionErrorCode,
} from 'expo-speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { useSpeechAvailable } from '@/hooks/use-speech-available';

/**
 * Há um só reconhecedor de voz no dispositivo, mas vários ecrãs/campos ouvem os seus eventos
 * (ex.: o carrinho fica montado por baixo do ecrã de produto). Só o "dono" actual trata os eventos.
 */
let activeOwner: symbol | null = null;

/**
 * Silêncio (sem texto novo) que conta como "acabei de falar". O Safari do iPhone continua a ouvir
 * e nunca marca o resultado como final até alguém parar o reconhecimento; o Chrome pára sozinho.
 */
const SILENCE_MS = 1200;

const ERROR_MESSAGES: Partial<Record<ExpoSpeechRecognitionErrorCode, string>> = {
  'not-allowed': 'Sem permissão para usar o microfone. Activa-a nas definições do telemóvel ou do browser.',
  'service-not-allowed': 'A voz não está disponível aqui. Usa o microfone do teclado para ditar.',
  'no-speech': 'Não ouvi nada. Toca no microfone e fala logo a seguir.',
  'speech-timeout': 'Não ouvi nada. Toca no microfone e fala logo a seguir.',
  'audio-capture': 'Não foi possível usar o microfone.',
  network: 'A voz precisa de internet. Verifica a ligação e tenta de novo.',
  'language-not-supported': 'O português não está disponível para voz neste dispositivo.',
  busy: 'O microfone está ocupado. Tenta de novo.',
};

export interface VoiceInput {
  /** O reconhecimento de voz existe neste dispositivo/browser. */
  available: boolean;
  listening: boolean;
  /** Texto reconhecido até agora (aparece enquanto a pessoa fala). */
  transcript: string;
  error: string | null;
  start: () => void;
  stop: () => void;
  toggle: () => void;
  clearError: () => void;
}

/**
 * Ditado por voz: toca para começar, toca para parar (ou pára sozinho quando a pessoa se cala).
 * `onResult` recebe o texto final. No Safari, se não chegar um resultado "final", usa o último parcial.
 */
export function useVoiceInput(onResult: (text: string) => void, lang = 'pt-PT'): VoiceInput {
  const available = useSpeechAvailable();
  const [owner] = useState(() => Symbol('voice'));
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);

  const lastText = useRef('');
  const delivered = useRef(false);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  });

  const deliver = useCallback((text: string) => {
    if (delivered.current || !text) return;
    delivered.current = true;
    onResultRef.current(text);
  }, []);

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    silenceTimer.current = null;
  }, []);

  const finish = useCallback(() => {
    clearSilenceTimer();
    if (activeOwner === owner) activeOwner = null;
    setListening(false);
  }, [clearSilenceTimer, owner]);

  useSpeechRecognitionEvent('result', (event) => {
    if (activeOwner !== owner) return;
    const text = event.results?.[0]?.transcript?.trim() ?? '';
    if (!text) return;
    lastText.current = text;
    setTranscript(text);
    clearSilenceTimer();
    if (event.isFinal) {
      deliver(text);
      return;
    }
    // A pessoa calou-se: entrega o que foi dito e desliga o microfone (sem precisar de tocar em parar)
    silenceTimer.current = setTimeout(() => {
      silenceTimer.current = null;
      if (activeOwner !== owner) return;
      deliver(lastText.current);
      ExpoSpeechRecognitionModule.stop();
    }, SILENCE_MS);
  });

  useSpeechRecognitionEvent('end', () => {
    if (activeOwner !== owner) return;
    deliver(lastText.current);
    finish();
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (activeOwner !== owner) return;
    if (event.error !== 'aborted') {
      setError(ERROR_MESSAGES[event.error] ?? 'Não foi possível reconhecer a voz. Tenta de novo.');
    }
    finish();
  });

  // Se o ecrã fechar a meio, pára de ouvir
  useEffect(
    () => () => {
      clearSilenceTimer();
      if (activeOwner === owner) {
        activeOwner = null;
        ExpoSpeechRecognitionModule.abort();
      }
    },
    [clearSilenceTimer, owner]
  );

  const begin = useCallback(() => {
    activeOwner = owner;
    setListening(true);
    try {
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        maxAlternatives: 1,
        continuous: false,
      });
    } catch {
      setError('Não foi possível iniciar o microfone.');
      finish();
    }
  }, [finish, lang, owner]);

  const start = useCallback(() => {
    if (!available) return;
    setError(null);
    setTranscript('');
    lastText.current = '';
    delivered.current = false;

    if (activeOwner && activeOwner !== owner) ExpoSpeechRecognitionModule.abort();

    if (Platform.OS === 'web') {
      // Na web o pedido de microfone é feito pelo próprio browser, e o iOS exige que start()
      // aconteça no mesmo toque (sem await antes).
      begin();
      return;
    }
    ExpoSpeechRecognitionModule.requestPermissionsAsync().then(({ granted }) => {
      if (granted) begin();
      else setError(ERROR_MESSAGES['not-allowed']!);
    });
  }, [available, begin, owner]);

  const stop = useCallback(() => {
    clearSilenceTimer();
    if (activeOwner === owner) ExpoSpeechRecognitionModule.stop();
  }, [clearSilenceTimer, owner]);

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop]);
  const clearError = useCallback(() => setError(null), []);

  return { available, listening, transcript, error, start, stop, toggle, clearError };
}
