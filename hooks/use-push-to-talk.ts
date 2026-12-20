import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { recognizerOwner } from '@/hooks/voice-owner';
import { getSpeechEngine, requestMicPermission } from '@/services/speech-engine';

/**
 * "Segurar e falar", como as mensagens de voz do WhatsApp:
 * pressionar → o microfone liga; falar; soltar → o texto é entregue logo.
 *
 * Rápido: ao soltar, se a pessoa já tinha parado de falar, entrega o que já foi reconhecido sem
 * esperar pelo fim do reconhecedor; senão espera no máximo ~0,6 s pela última palavra.
 * Fiável: nunca começa uma vez nova antes de a anterior acabar (no iPhone isso deixava-o surdo).
 */

export type TalkState =
  /** À espera de um toque. */
  | 'idle'
  /** Dedo no botão, microfone ligado. */
  | 'recording'
  /** Soltou: a juntar as últimas palavras. */
  | 'finishing';

export type TalkMode = 'any' | 'name' | 'price';

export interface PushToTalk {
  available: boolean;
  state: TalkState;
  mode: TalkMode;
  /** O que está a ser dito agora. */
  text: string;
  /** O microfone já está a captar (a pessoa pode falar). */
  live: boolean;
  error: string | null;
  press: (mode?: TalkMode) => void;
  release: () => void;
  cancel: () => void;
}

/** Ao soltar: entregar logo se a última palavra chegou há mais do que isto. */
const SETTLED_MS = 350;
/** Ao soltar: esperar no máximo isto pela última palavra. */
const MAX_FINISH_MS = 650;
/** Toque curto (não segurou): explicar como se usa. */
const TAP_MS = 300;
/** Se a vez anterior não avisar que acabou, forçar ao fim disto. */
const BUSY_WAIT_MS = 700;

const FATAL: Record<string, string> = {
  'not-allowed': 'Sem permissão para usar o microfone. Activa-a nas definições do browser.',
  'service-not-allowed': 'A voz não está disponível aqui. Podes escrever as ordens no menu.',
  'audio-capture': 'Não foi possível usar o microfone.',
  'language-not-supported': 'O português não está disponível para voz neste dispositivo.',
};

interface Take {
  mode: TalkMode;
  pressedAt: number;
  releasedAt: number;
  released: boolean;
  done: boolean;
  /** Texto de vezes anteriores do mesmo toque (o reconhecedor acabou a meio e recomeçou). */
  carried: string;
  current: string;
  stable: boolean;
  lastTextAt: number;
}

export interface TalkResult {
  text: string;
  mode: TalkMode;
  /** Foi só um toque (não segurou). */
  tap: boolean;
}

const engine = getSpeechEngine();

export function usePushToTalk(onResult: (result: TalkResult) => void, lang = 'pt-PT'): PushToTalk {
  const [available] = useState(() => engine.available());
  const [owner] = useState(() => Symbol('push-to-talk'));
  const [state, setState] = useState<TalkState>('idle');
  const [mode, setMode] = useState<TalkMode>('any');
  const [text, setText] = useState('');
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = useRef<Take | null>(null);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const permission = useRef<boolean | null>(null);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  });

  const full = (t: Take) => [t.carried, t.current].filter(Boolean).join(' ').trim();

  const clearTimers = () => {
    if (finishTimer.current) clearTimeout(finishTimer.current);
    if (busyTimer.current) clearTimeout(busyTimer.current);
    finishTimer.current = null;
    busyTimer.current = null;
  };

  const deliver = useCallback(() => {
    const t = take.current;
    if (!t || t.done) return;
    t.done = true;
    take.current = null;
    clearTimers();
    setState('idle');
    setLive(false);
    setText('');
    if (engine.busy) {
      try {
        engine.stop();
      } catch {
        // ignorar
      }
    }
    const held = (t.releasedAt || Date.now()) - t.pressedAt;
    onResultRef.current({ text: full(t), mode: t.mode, tap: held < TAP_MS && !full(t) });
  }, []);

  /** Para recomeçar de dentro do próprio `begin` (o reconhecedor acabou com o dedo no botão). */
  const beginRef = useRef<() => void>(() => {});

  const begin = useCallback(() => {
    const t = take.current;
    if (!t || t.done) return;
    recognizerOwner.current = owner;
    try {
      engine.start(lang, {
        onStart: () => {
          if (take.current === t) setLive(true);
        },
        onText: (said, stable) => {
          if (take.current !== t || t.done) return;
          t.current = said;
          t.stable = stable;
          t.lastTextAt = Date.now();
          setText(full(t));
          // Já soltou e chegou o texto final: entregar
          if (t.released && stable) deliver();
        },
        onError: (code) => {
          if (take.current !== t) return;
          const fatal = FATAL[code];
          if (fatal) {
            setError(fatal);
            t.done = true;
            take.current = null;
            clearTimers();
            setState('idle');
            setLive(false);
            setText('');
          }
          // no-speech / aborted / network: o 'end' a seguir decide
        },
        onEnd: () => {
          if (take.current !== t || t.done) return;
          if (t.released) {
            deliver();
            return;
          }
          // Ainda com o dedo no botão e o reconhecedor acabou (pausa longa): continuar a ouvir
          t.carried = full(t);
          t.current = '';
          setLive(false);
          beginRef.current();
        },
      });
    } catch {
      // Ainda ocupado (a vez anterior não acabou): tentar de novo daqui a pouco
      busyTimer.current = setTimeout(() => {
        try {
          engine.abort();
        } catch {
          // ignorar
        }
        busyTimer.current = setTimeout(() => beginRef.current(), 150);
      }, 150);
    }
  }, [deliver, lang, owner]);
  useEffect(() => {
    beginRef.current = begin;
  }, [begin]);

  const press = useCallback(
    (nextMode: TalkMode = 'any') => {
      if (!available) {
        setError('A voz não está disponível neste browser. Podes escrever as ordens no menu.');
        return;
      }
      if (take.current && !take.current.released) return;
      // Tocou outra vez enquanto a anterior ainda acabava: entrega-a já
      if (take.current) deliver();
      setError(null);
      setText('');
      setLive(false);
      setMode(nextMode);
      setState('recording');
      take.current = {
        mode: nextMode,
        pressedAt: Date.now(),
        releasedAt: 0,
        released: false,
        done: false,
        carried: '',
        current: '',
        stable: true,
        lastTextAt: 0,
      };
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
        setState('idle');
        take.current = null;
        return;
      }
      if (permission.current === null) {
        // 1.ª vez (app nativa): pedir permissão; na web o browser pede ao começar
        void requestMicPermission().then((granted) => {
          permission.current = granted;
          if (!granted) {
            setError(FATAL['not-allowed']);
            setState('idle');
            take.current = null;
          } else if (take.current && !take.current.released) {
            begin();
          }
        });
        return;
      }
      if (engine.busy) {
        // A vez anterior ainda não acabou: começar assim que acabar (nunca dois ao mesmo tempo)
        const t = take.current;
        let started = false;
        const go = () => {
          if (started || take.current !== t) return;
          started = true;
          if (busyTimer.current) clearTimeout(busyTimer.current);
          busyTimer.current = null;
          begin();
        };
        engine.whenIdle(go);
        busyTimer.current = setTimeout(() => {
          try {
            engine.abort();
          } catch {
            // ignorar
          }
          engine.whenIdle(go);
          setTimeout(go, 200);
        }, BUSY_WAIT_MS);
        try {
          engine.stop();
        } catch {
          // ignorar
        }
        return;
      }
      begin();
    },
    [available, begin, deliver, owner]
  );

  const release = useCallback(() => {
    const t = take.current;
    if (!t || t.released) return;
    t.released = true;
    t.releasedAt = Date.now();
    // Só um toque (não segurou nem disse nada): responder já
    if (t.releasedAt - t.pressedAt < TAP_MS && !full(t)) {
      if (engine.busy) {
        try {
          engine.abort();
        } catch {
          // ignorar
        }
      }
      clearTimers();
      deliver();
      return;
    }
    if (busyTimer.current) {
      // Soltou antes de o microfone ligar
      clearTimers();
      deliver();
      return;
    }
    setState('finishing');
    const said = full(t);
    // Já tinha parado de falar: entregar já (sem esperar o reconhecedor)
    if (said && t.stable && Date.now() - t.lastTextAt > SETTLED_MS) {
      deliver();
      return;
    }
    try {
      engine.stop();
    } catch {
      // ignorar
    }
    finishTimer.current = setTimeout(deliver, MAX_FINISH_MS);
  }, [deliver]);

  const cancel = useCallback(() => {
    const t = take.current;
    if (t) t.done = true;
    take.current = null;
    clearTimers();
    setState('idle');
    setLive(false);
    setText('');
    if (engine.busy && recognizerOwner.current === owner) {
      try {
        engine.abort();
      } catch {
        // ignorar
      }
    }
     
  }, [owner]);

  // Sair da app a meio: desliga
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status !== 'active') cancel();
    });
    return () => subscription.remove();
  }, [cancel]);

  useEffect(() => () => cancel(), [cancel]);

  return { available, state, mode, text, live, error, press, release, cancel };
}
