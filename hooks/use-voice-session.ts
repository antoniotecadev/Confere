import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useSpeechAvailable } from '@/hooks/use-speech-available';
import { recognizerOwner } from '@/hooks/voice-owner';
import { speechOut } from '@/services/speech-out';

/**
 * Escuta contínua do modo inteligente: ouve sem toques enquanto o modo estiver aberto.
 *
 * - Chrome / Android / app nativa Android: `continuous` — cada frase chega como resultado final.
 * - iPhone (Safari, app instalada e nativa): o iOS só marca o resultado como final quando se pára,
 *   por isso usamos sessões curtas em ciclo: silêncio de ~1 s → frase entregue → pára → recomeça.
 * - Se o sistema recusar recomeçar sem um toque, fica em "toca para falar" (`blocked`), sem erro.
 */

export type VoiceSessionState =
  /** Desligada (modo fechado). */
  | 'idle'
  /** A ligar o microfone. */
  | 'starting'
  /** A ouvir, ainda sem voz. */
  | 'listening'
  /** A ouvir alguém a falar (há texto provisório). */
  | 'hearing'
  /** Em pausa por pedido ("espera"). */
  | 'paused'
  /** Precisa de um toque para voltar a ouvir. */
  | 'blocked'
  /** Sem microfone/permissão/língua: o modo funciona só com toques e teclado. */
  | 'error';

export interface VoiceSession {
  available: boolean;
  state: VoiceSessionState;
  /** O que está a ser dito agora (aparece enquanto a pessoa fala). */
  interim: string;
  error: string | null;
  /** Ligar (chamar dentro de um toque: no iPhone o microfone só arranca com um gesto). */
  start: () => void;
  stop: () => void;
  pause: () => void;
  /** Retomar depois de pausa, bloqueio ou erro (também dentro de um toque). */
  resume: () => void;
  /** Ignora o microfone enquanto a app fala; no iPhone desliga-o mesmo, para a voz se ouvir bem. */
  speak: (text: string) => Promise<void>;
}

const SILENCE_MS = 1000;
const RESTART_DELAY_MS = 120;
/** Recomeços muito seguidos (o browser a recusar): parar e pedir um toque. */
const MAX_FAST_RESTARTS = 6;
const FAST_WINDOW_MS = 8000;

const FATAL: Record<string, string> = {
  'not-allowed': 'Sem permissão para usar o microfone. Activa-a nas definições e toca no agente.',
  'service-not-allowed': 'A voz não está disponível aqui. Podes escrever as ordens no teclado.',
  'audio-capture': 'Não foi possível usar o microfone.',
  'language-not-supported': 'O português não está disponível para voz neste dispositivo.',
};

function isIOS(): boolean {
  if (Platform.OS === 'ios') return true;
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  // iPadOS apresenta-se como Mac com ecrã táctil
  return /iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

export function useVoiceSession(onUtterance: (text: string) => void, lang = 'pt-PT'): VoiceSession {
  const available = useSpeechAvailable();
  const [owner] = useState(() => Symbol('voice-session'));
  const [segmented] = useState(isIOS);
  const [state, setState] = useState<VoiceSessionState>('idle');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);

  /** O modo quer ouvir (aberto e sem pausa). */
  const wanted = useRef(false);
  /** O reconhecedor está ligado (entre start e end). */
  const running = useRef(false);
  /** Microfone desligado de propósito enquanto a app fala (iPhone). */
  const holding = useRef(false);
  const pending = useRef('');
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const restarts = useRef<number[]>([]);
  const lastDelivered = useRef({ text: '', at: 0 });
  const onUtteranceRef = useRef(onUtterance);
  useEffect(() => {
    onUtteranceRef.current = onUtterance;
  });

  const mine = () => recognizerOwner.current === owner;

  const clearTimers = useCallback(() => {
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    if (restartTimer.current) clearTimeout(restartTimer.current);
    silenceTimer.current = null;
    restartTimer.current = null;
  }, []);

  /** Entrega uma frase uma só vez (o Chrome às vezes repete o final; o iPhone dá parciais). */
  const deliver = useCallback((raw: string) => {
    const text = raw.trim();
    pending.current = '';
    if (!text) return;
    const last = lastDelivered.current;
    if (Date.now() - last.at < 4000 && (last.text === text || last.text.endsWith(text))) return;
    if (speechOut.isEcho(text)) return;
    lastDelivered.current = { text, at: Date.now() };
    onUtteranceRef.current(text);
  }, []);

  const launch = useCallback(() => {
    if (!wanted.current || running.current || holding.current) return;
    recognizerOwner.current = owner;
    running.current = true;
    setState((current) => (current === 'hearing' || current === 'listening' ? current : 'starting'));
    try {
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        maxAlternatives: 1,
        continuous: !segmented,
        // Android: não cortar a frase cedo demais
        androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 1200 },
      });
    } catch {
      running.current = false;
      setState('blocked');
    }
  }, [lang, owner, segmented]);

  const scheduleRestart = useCallback(() => {
    if (!wanted.current || holding.current) return;
    const now = Date.now();
    restarts.current = [...restarts.current.filter((t) => now - t < FAST_WINDOW_MS), now];
    if (restarts.current.length > MAX_FAST_RESTARTS) {
      // O browser não deixa ouvir sem um toque: o agente fica à espera do toque
      restarts.current = [];
      setState('blocked');
      return;
    }
    restartTimer.current = setTimeout(launch, RESTART_DELAY_MS);
  }, [launch]);

  useSpeechRecognitionEvent('start', () => {
    if (!mine()) return;
    setState((current) => (current === 'hearing' ? current : 'listening'));
  });

  useSpeechRecognitionEvent('result', (event) => {
    if (!mine() || !wanted.current) return;
    const text = event.results?.[0]?.transcript?.trim() ?? '';
    if (!text) return;
    // A app está a falar: o que se ouve é a própria voz
    if (speechOut.shouldIgnoreMic()) {
      pending.current = '';
      return;
    }
    if (silenceTimer.current) clearTimeout(silenceTimer.current);
    if (event.isFinal) {
      // A frase acabou: sai da legenda "em directo" (o ecrã mostra-a como ouvida)
      setInterim('');
      deliver(text);
      setState('listening');
      return;
    }
    pending.current = text;
    setInterim(text);
    setState('hearing');
    // Silêncio: a pessoa acabou a frase (necessário no iPhone, rede de segurança nos outros)
    silenceTimer.current = setTimeout(
      () => {
        silenceTimer.current = null;
        if (!pending.current) return;
        setInterim('');
        deliver(pending.current);
        setState('listening');
        if (segmented) ExpoSpeechRecognitionModule.stop();
      },
      segmented ? SILENCE_MS : SILENCE_MS * 2.5
    );
  });

  useSpeechRecognitionEvent('end', () => {
    if (!mine()) return;
    running.current = false;
    if (pending.current && !speechOut.shouldIgnoreMic()) deliver(pending.current);
    pending.current = '';
    if (wanted.current && !holding.current) scheduleRestart();
  });

  useSpeechRecognitionEvent('error', (event) => {
    if (!mine()) return;
    const message = FATAL[event.error];
    if (message) {
      wanted.current = false;
      running.current = false;
      clearTimers();
      setError(message);
      setState('error');
      return;
    }
    if (event.error === 'network') setError('A voz precisa de internet. Verifica a ligação.');
    // no-speech, aborted, speech-timeout, busy…: o 'end' a seguir recomeça
  });

  const start = useCallback(() => {
    if (!available) {
      setState('error');
      setError('A voz não está disponível neste browser. Podes escrever as ordens no teclado.');
      return;
    }
    setError(null);
    setInterim('');
    wanted.current = true;
    holding.current = false;
    restarts.current = [];
    if (recognizerOwner.current && recognizerOwner.current !== owner) ExpoSpeechRecognitionModule.abort();
    if (Platform.OS === 'web') {
      // iPhone: start() tem de acontecer neste toque, sem await antes
      launch();
      return;
    }
    setState('starting');
    ExpoSpeechRecognitionModule.requestPermissionsAsync().then(({ granted }) => {
      if (granted) launch();
      else {
        wanted.current = false;
        setError(FATAL['not-allowed']);
        setState('error');
      }
    });
  }, [available, launch, owner]);

  const stop = useCallback(() => {
    wanted.current = false;
    holding.current = false;
    clearTimers();
    pending.current = '';
    setInterim('');
    setState('idle');
    if (mine()) {
      ExpoSpeechRecognitionModule.abort();
      recognizerOwner.current = null;
    }
    running.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearTimers, owner]);

  const pause = useCallback(() => {
    wanted.current = false;
    clearTimers();
    pending.current = '';
    setInterim('');
    if (mine()) ExpoSpeechRecognitionModule.abort();
    running.current = false;
    setState('paused');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearTimers, owner]);

  const resume = useCallback(() => start(), [start]);

  const speak = useCallback(
    async (text: string) => {
      if (!speechOut.enabled || !text) return;
      // iPhone: com o microfone ligado a voz sai baixinha e é ouvida como ordem — desliga durante a fala
      if (segmented && wanted.current) {
        holding.current = true;
        clearTimers();
        pending.current = '';
        if (mine()) ExpoSpeechRecognitionModule.abort();
        running.current = false;
      }
      await speechOut.say(text);
      if (segmented && holding.current) {
        holding.current = false;
        if (wanted.current) scheduleRestart();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clearTimers, scheduleRestart, segmented]
  );

  // Ao sair da app (ou mudar de separador) pára de ouvir; ao voltar, recomeça
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status !== 'active' && wanted.current && mine()) {
        clearTimers();
        ExpoSpeechRecognitionModule.abort();
        running.current = false;
      } else if (status === 'active' && wanted.current && !running.current) {
        scheduleRestart();
      }
    });
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearTimers, scheduleRestart]);

  // Fechar o ecrã a meio: desliga tudo
  useEffect(
    () => () => {
      wanted.current = false;
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      if (restartTimer.current) clearTimeout(restartTimer.current);
      if (recognizerOwner.current === owner) {
        ExpoSpeechRecognitionModule.abort();
        recognizerOwner.current = null;
      }
    },
    [owner]
  );

  return { available, state, interim, error, start, stop, pause, resume, speak };
}
