import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
  type ExpoSpeechRecognitionErrorCode,
} from '@/services/speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { isOnlineNow } from '@/hooks/use-online';
import { useSpeechAvailable } from '@/hooks/use-speech-available';
import { recognizerOwner } from '@/hooks/voice-owner';
import { NO_INTERNET } from '@/utils/offline-message';


/**
 * Silêncio (sem texto novo) que conta como "acabei de falar". O Safari do iPhone continua a ouvir
 * e nunca marca o resultado como final até alguém parar o reconhecimento; o Chrome pára sozinho.
 */
const SILENCE_MS = 1200;

/** Sem internet a voz do browser não funciona; o microfone do teclado funciona. */
const OFFLINE_MESSAGE = `${NO_INTERNET} Usa o microfone do teclado para ditar.`;

const ERROR_MESSAGES: Partial<Record<ExpoSpeechRecognitionErrorCode, string>> = {
  'not-allowed': 'Sem permissão para usar o microfone. Activa-a nas definições do telemóvel ou do browser.',
  // No iPhone, sem internet o erro é este (e não "network")
  'service-not-allowed':
    'A voz não funcionou. Confirma se tens internet (dados móveis ou Wi-Fi). Usa o microfone do teclado para ditar.',
  'no-speech': 'Não ouvi nada. Toca no microfone e fala logo a seguir.',
  'speech-timeout': 'Não ouvi nada. Toca no microfone e fala logo a seguir.',
  'audio-capture': 'Não foi possível usar o microfone.',
  network: OFFLINE_MESSAGE,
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
    if (recognizerOwner.current === owner) recognizerOwner.current = null;
    setListening(false);
  }, [clearSilenceTimer, owner]);

  useSpeechRecognitionEvent('result', (event) => {
    if (recognizerOwner.current !== owner) return;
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
      if (recognizerOwner.current !== owner) return;
      deliver(lastText.current);
      ExpoSpeechRecognitionModule.stop();
    }, SILENCE_MS);
  });

  useSpeechRecognitionEvent('end', () => {
    if (recognizerOwner.current !== owner) return;
    deliver(lastText.current);
    finish();
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (recognizerOwner.current !== owner) return;
    if (event.error !== 'aborted') {
      const offline = !isOnlineNow() && event.error !== 'not-allowed';
      setError(offline ? OFFLINE_MESSAGE : (ERROR_MESSAGES[event.error] ?? 'Não foi possível reconhecer a voz. Tenta de novo.'));
    }
    finish();
  });

  // Se o ecrã fechar a meio, pára de ouvir
  useEffect(
    () => () => {
      clearSilenceTimer();
      if (recognizerOwner.current === owner) {
        recognizerOwner.current = null;
        ExpoSpeechRecognitionModule.abort();
      }
    },
    [clearSilenceTimer, owner]
  );

  const begin = useCallback(() => {
    recognizerOwner.current = owner;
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

    if (recognizerOwner.current && recognizerOwner.current !== owner) ExpoSpeechRecognitionModule.abort();

    if (Platform.OS === 'web') {
      // Sem rede a voz do browser nem chega a funcionar: diz logo o que fazer
      if (!isOnlineNow()) {
        setError(OFFLINE_MESSAGE);
        return;
      }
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
    if (recognizerOwner.current === owner) ExpoSpeechRecognitionModule.stop();
  }, [clearSilenceTimer, owner]);

  const toggle = useCallback(() => (listening ? stop() : start()), [listening, start, stop]);
  const clearError = useCallback(() => setError(null), []);

  return { available, listening, transcript, error, start, stop, toggle, clearError };
}
