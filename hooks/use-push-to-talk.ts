import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from '@/services/speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useSpeechAvailable } from '@/hooks/use-speech-available';
import { recognizerOwner } from '@/hooks/voice-owner';

/**
 * Falar com o modo inteligente. Usa o reconhecedor exactamente como o microfone do campo de produto
 * (que funciona no Safari e no Chrome, no iPhone e no Android): um reconhecimento novo de cada vez,
 * sem modo contínuo, começado no próprio toque.
 *
 * Duas maneiras:
 * - **Tocar**: ouve e pára sozinho quando a pessoa se cala (ou ao tocar outra vez);
 * - **Segurar**: como no WhatsApp, ouve enquanto o dedo estiver no botão e escreve ao soltar.
 *
 * Nunca fica a religar sem fim: se o reconhecedor acabar sem ter ouvido nada, pára e diz porquê.
 */

export type TalkState =
  /** À espera de um toque. */
  | 'idle'
  /** Microfone ligado. */
  | 'recording'
  /** A juntar as últimas palavras. */
  | 'finishing';

export type TalkMode = 'any' | 'name' | 'price';

export interface PushToTalk {
  available: boolean;
  state: TalkState;
  mode: TalkMode;
  /** Ouve até a pessoa se calar (foi um toque, não segurou). */
  handsFree: boolean;
  /** O que está a ser dito agora. */
  text: string;
  /** O microfone já está a captar (a pessoa pode falar). */
  live: boolean;
  error: string | null;
  press: (mode?: TalkMode) => void;
  release: () => void;
  cancel: () => void;
}

export interface TalkResult {
  text: string;
  mode: TalkMode;
  /** Sem texto: o que aconteceu, para perceber porque falhou (ex.: "erro no-speech · ligou · com som · 400 ms"). */
  diagnostic: string;
  /** Código de erro do reconhecedor (ex.: "network" = precisa de internet). */
  code: string | null;
}

/** Ao soltar: entregar logo se a última palavra chegou há mais do que isto. */
const SETTLED_MS = 350;
/** Ao soltar: esperar no máximo isto pela última palavra. */
const MAX_FINISH_MS = 700;
/** Menos do que isto no botão é um toque (ouve até a pessoa se calar). */
const TAP_MS = 350;
/** Depois de um toque: silêncio que conta como "acabei" (o mesmo do microfone do campo). */
const SILENCE_MS = 1200;
/** Depois de um toque: desistir se não ouvir nada. */
const HANDS_FREE_TIMEOUT_MS = 8000;
/** Se a vez anterior não avisar que acabou, avançar ao fim disto. */
const BUSY_WAIT_MS = 700;
/** Com o dedo no botão, o reconhecedor pode acabar numa pausa: recomeçar no máximo isto. */
const MAX_RESTARTS = 2;

const FATAL: Record<string, string> = {
  'not-allowed': 'Sem permissão para usar o microfone. Activa-a nas definições do browser.',
  'service-not-allowed':
    'A voz não funcionou. Confirma se tens internet (dados móveis ou Wi-Fi). Podes ditar com o teclado no menu.',
  'audio-capture': 'Não foi possível usar o microfone.',
  'language-not-supported': 'O português não está disponível para voz neste dispositivo.',
};

interface Take {
  mode: TalkMode;
  pressedAt: number;
  releasedAt: number;
  released: boolean;
  handsFree: boolean;
  finishing: boolean;
  done: boolean;
  /** Texto de vezes anteriores do mesmo toque (o reconhecedor acabou numa pausa e recomeçou). */
  carried: string;
  finals: string[];
  interim: string;
  lastTextAt: number;
  restarts: number;
  /** Para o diagnóstico. */
  started: boolean;
  heardSound: boolean;
  errorCode: string | null;
}

/** Junta as partes finais sem repetir (o Chrome no Android às vezes devolve o texto acumulado). */
function joinParts(parts: string[]): string {
  let text = '';
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (!text) text = part;
    else if (part.toLowerCase().startsWith(text.toLowerCase())) text = part;
    else if (!text.toLowerCase().endsWith(part.toLowerCase())) text = `${text} ${part}`;
  }
  return text;
}

const full = (t: Take) => joinParts([t.carried, ...t.finals, t.interim]);

function diagnose(t: Take): string {
  const ms = (t.releasedAt || Date.now()) - t.pressedAt;
  const duration = ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
  return [
    t.errorCode ? `erro ${t.errorCode}` : 'sem erro',
    t.started ? 'ligou' : 'não ligou',
    t.heardSound ? 'com som' : 'sem som',
    t.restarts ? `${t.restarts} recomeços` : '',
    duration,
  ]
    .filter(Boolean)
    .join(' · ');
}

const startRecognizer = (lang: string) =>
  ExpoSpeechRecognitionModule.start({
    lang,
    interimResults: true,
    maxAlternatives: 1,
    continuous: false,
    // App Android: uma pausa curta a meio da frase não acaba o reconhecimento
    ...(Platform.OS === 'android'
      ? {
          androidIntentOptions: {
            EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 4000,
            EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 4000,
          },
        }
      : {}),
  });

export function usePushToTalk(onResult: (result: TalkResult) => void, lang = 'pt-PT'): PushToTalk {
  const available = useSpeechAvailable();
  const [owner] = useState(() => Symbol('push-to-talk'));
  const [state, setState] = useState<TalkState>('idle');
  const [mode, setMode] = useState<TalkMode>('any');
  const [handsFree, setHandsFree] = useState(false);
  const [text, setText] = useState('');
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = useRef<Take | null>(null);
  /** Reconhecimentos começados por este hook que ainda não acabaram. */
  const open = useRef(0);
  const idleWaiters = useRef<(() => void)[]>([]);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const permission = useRef<boolean | null>(Platform.OS === 'web' ? true : null);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  });

  const mine = () => recognizerOwner.current === owner;

  const clearTimers = () => {
    for (const timer of [finishTimer, silenceTimer, busyTimer]) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const reset = () => {
    clearTimers();
    setState('idle');
    setHandsFree(false);
    setLive(false);
    setText('');
  };

  const deliver = useCallback(() => {
    const t = take.current;
    if (!t || t.done) return;
    t.done = true;
    take.current = null;
    reset();
    if (open.current > 0 && mine()) {
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {
        // ignorar
      }
    }
    const said = full(t);
    onResultRef.current({ text: said, mode: t.mode, diagnostic: said ? '' : diagnose(t), code: t.errorCode });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Pára de ouvir e entrega assim que chegar a última palavra (no máximo ~0,7 s). */
  const finish = useCallback(() => {
    const t = take.current;
    if (!t || t.done || t.finishing) return;
    t.finishing = true;
    clearTimers();
    setState('finishing');
    const said = full(t);
    if (said && !t.interim && Date.now() - t.lastTextAt > SETTLED_MS) {
      deliver();
      return;
    }
    if (open.current > 0) {
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {
        // ignorar
      }
    }
    finishTimer.current = setTimeout(deliver, MAX_FINISH_MS);
  }, [deliver]);

  const begin = useCallback(() => {
    const t = take.current;
    if (!t || t.done) return;
    recognizerOwner.current = owner;
    t.finals = [];
    t.interim = '';
    try {
      startRecognizer(lang);
      open.current += 1;
    } catch {
      t.errorCode = t.errorCode ?? 'start';
      deliver();
    }
  }, [deliver, lang, owner]);

  // ── Eventos do reconhecedor (os mesmos do microfone do campo) ─────────────
  useSpeechRecognitionEvent('start', () => {
    const t = take.current;
    if (!mine() || !t) return;
    t.started = true;
    setLive(true);
  });

  useSpeechRecognitionEvent('audiostart', () => {
    if (mine() && take.current) take.current.heardSound = true;
  });

  useSpeechRecognitionEvent('speechstart', () => {
    if (mine() && take.current) take.current.heardSound = true;
  });

  useSpeechRecognitionEvent('result', (event) => {
    const t = take.current;
    if (!mine() || !t || t.done) return;
    const said = event.results?.[0]?.transcript ?? '';
    if (event.isFinal) {
      if (said.trim()) t.finals.push(said);
      t.interim = '';
    } else {
      t.interim = said;
    }
    t.heardSound = true;
    t.lastTextAt = Date.now();
    setText(full(t));
    // Já soltou e chegou o texto final: entregar
    if (t.released && !t.handsFree && !t.interim && full(t)) {
      deliver();
      return;
    }
    // Depois de um toque: calou-se → acabou
    if (t.handsFree && !t.finishing) {
      if (silenceTimer.current) clearTimeout(silenceTimer.current);
      silenceTimer.current = setTimeout(finish, SILENCE_MS);
    }
  });

  useSpeechRecognitionEvent('error', (event) => {
    const t = take.current;
    if (!mine() || !t) return;
    t.errorCode = event.error;
    const fatal = FATAL[event.error];
    if (fatal) {
      setError(fatal);
      t.done = true;
      take.current = null;
      reset();
    }
    // no-speech / aborted / network: o 'end' a seguir decide
  });

  useSpeechRecognitionEvent('end', () => {
    if (!mine()) return;
    open.current = Math.max(0, open.current - 1);
    if (open.current === 0) {
      const waiting = idleWaiters.current;
      idleWaiters.current = [];
      waiting.forEach((callback) => callback());
    }
    // Fim de um reconhecimento antigo (cancelado): não é desta vez
    if (open.current > 0) return;
    const t = take.current;
    if (!t || t.done) return;
    setLive(false);
    const said = full(t);
    // Dedo ainda no botão e o reconhecedor acabou numa pausa: continuar a ouvir (poucas vezes)
    if (!t.released && !t.handsFree && said && t.restarts < MAX_RESTARTS) {
      t.restarts += 1;
      t.carried = said;
      begin();
      return;
    }
    // Acabou (ou nunca chegou a ouvir): entregar o que houver. Nunca religar em ciclo.
    deliver();
  });

  // ── Toques ────────────────────────────────────────────────────────────────
  const press = useCallback(
    (nextMode: TalkMode = 'any') => {
      if (!available) {
        setError('A voz não está disponível neste browser. Podes escrever as ordens no menu.');
        return;
      }
      const current = take.current;
      if (current && !current.released) return;
      // Tocou para terminar (estava a ouvir depois de um toque)
      if (current?.handsFree && !current.done) {
        finish();
        return;
      }
      // Ainda a acabar a anterior: entrega-a já
      if (current) deliver();

      setError(null);
      setText('');
      setLive(false);
      setMode(nextMode);
      setHandsFree(false);
      setState('recording');
      const t: Take = {
        mode: nextMode,
        pressedAt: Date.now(),
        releasedAt: 0,
        released: false,
        handsFree: false,
        finishing: false,
        done: false,
        carried: '',
        finals: [],
        interim: '',
        lastTextAt: 0,
        restarts: 0,
        started: false,
        heardSound: false,
        errorCode: null,
      };
      take.current = t;

      // Outro microfone da app (ex.: o do campo de produto) não pode estar ligado
      if (recognizerOwner.current && recognizerOwner.current !== owner) {
        try {
          ExpoSpeechRecognitionModule.abort();
        } catch {
          // ignorar
        }
      }

      if (permission.current === false) {
        setError(FATAL['not-allowed']);
        take.current = null;
        reset();
        return;
      }
      if (permission.current === null) {
        // App nativa, 1.ª vez: pedir permissão (na web o browser pede ao começar)
        void ExpoSpeechRecognitionModule.requestPermissionsAsync().then(({ granted }) => {
          permission.current = granted;
          if (!granted) {
            setError(FATAL['not-allowed']);
            if (take.current === t) take.current = null;
            reset();
          } else if (take.current === t) {
            begin();
          }
        });
        return;
      }

      if (open.current > 0) {
        // A vez anterior ainda não acabou: começar assim que acabar (nunca duas ao mesmo tempo)
        let started = false;
        const go = () => {
          if (started || take.current !== t) return;
          started = true;
          if (busyTimer.current) clearTimeout(busyTimer.current);
          busyTimer.current = null;
          begin();
        };
        idleWaiters.current.push(go);
        busyTimer.current = setTimeout(() => {
          open.current = 0;
          go();
        }, BUSY_WAIT_MS);
        try {
          ExpoSpeechRecognitionModule.abort();
        } catch {
          // ignorar
        }
        return;
      }
      // Começar já, dentro do toque (o iPhone exige-o)
      begin();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [available, begin, deliver, finish, owner]
  );

  const release = useCallback(() => {
    const t = take.current;
    if (!t || t.released || t.done) return;
    t.released = true;
    t.releasedAt = Date.now();
    // Foi só um toque: continua a ouvir até a pessoa se calar (como o microfone do campo)
    if (t.releasedAt - t.pressedAt < TAP_MS && !full(t)) {
      t.handsFree = true;
      setHandsFree(true);
      silenceTimer.current = setTimeout(finish, HANDS_FREE_TIMEOUT_MS);
      return;
    }
    finish();
  }, [finish]);

  const cancel = useCallback(() => {
    const t = take.current;
    if (t) t.done = true;
    take.current = null;
    reset();
    if (open.current > 0 && mine()) {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // ignorar
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner]);

  // Sair da app a meio: desliga
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status !== 'active') cancel();
    });
    return () => subscription.remove();
  }, [cancel]);

  useEffect(() => () => cancel(), [cancel]);

  return { available, state, mode, handsFree, text, live, error, press, release, cancel };
}
