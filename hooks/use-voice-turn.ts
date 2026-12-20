import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useSpeechAvailable } from '@/hooks/use-speech-available';
import { recognizerOwner } from '@/hooks/voice-owner';
import { speechOut } from '@/services/speech-out';
import { joinThousands } from '@/utils/voice-commands';

/**
 * Escuta por vez, como um assistente: ouve UMA frase → entrega-a → o ecrã responde → (pode) ouvir outra.
 *
 * Porquê por vez e não "sempre ligado": no telemóvel, ouvir ao mesmo tempo que a app fala ou toca
 * sons faz o browser cortar o microfone, e religá-lo sem um toque é muitas vezes recusado (iPhone).
 * Aqui o microfone nunca está ligado enquanto a app fala, e cada vez tem início e fim claros.
 *
 * O fim da frase vem do silêncio, mas o silêncio depende do que já foi dito:
 * - a frase já acaba num preço ("arroz 2500") → termina depressa;
 * - só há o nome ("arroz…") → espera mais, porque é normal pensar antes de dizer o preço.
 * Tocar no agente durante a escuta termina a frase logo.
 */

export type TurnState =
  /** Microfone desligado: à espera de um toque (ou da próxima vez automática). */
  | 'idle'
  /** A ligar o microfone. */
  | 'starting'
  /** A ouvir, ainda sem voz. */
  | 'listening'
  /** Alguém está a falar (há texto provisório). */
  | 'hearing'
  /** A frase acabou; a fechar o microfone e a juntar o texto. */
  | 'processing';

/** O que se espera ouvir: qualquer ordem, só o nome ou só o preço. */
export type TurnMode = 'any' | 'name' | 'price';

export interface VoiceTurnHandlers {
  /** Uma frase completa (texto vazio = não se ouviu nada). */
  onPhrase: (text: string, mode: TurnMode, auto: boolean) => void;
  /** O sistema recusou ligar o microfone sem um toque: passar a "toca para falar". */
  onRefused?: () => void;
}

export interface VoiceTurn {
  available: boolean;
  state: TurnState;
  mode: TurnMode;
  /** O que está a ser dito agora. */
  interim: string;
  error: string | null;
  /**
   * Ouvir uma frase. Num toque funciona sempre; com `auto` (sem toque) pode ser recusado → `onRefused`.
   */
  listen: (mode?: TurnMode, options?: { auto?: boolean }) => void;
  /** Terminar a frase já (toque durante a escuta). */
  finish: () => void;
  /** Mudar o que se espera ouvir sem desligar o microfone (tocar no campo "Preço" a meio). */
  switchMode: (mode: TurnMode) => void;
  /** Desligar sem entregar nada. */
  cancel: () => void;
}

/** Silêncio que termina a frase, conforme o que já foi dito. */
const SILENCE_AFTER_PRICE_MS = 1100;
const SILENCE_AFTER_NAME_MS = 2300;
const SILENCE_OTHER_MS = 1600;
/** Ninguém falou: desistir. */
const NO_SPEECH_MS = 6500;
/** Frase muito longa: cortar. */
const MAX_TURN_MS = 15000;
/** O microfone não arrancou (o sistema recusou sem avisar). */
const START_TIMEOUT_MS = 3000;
/** Depois de pedir para parar, esperar o resultado final. */
const END_WAIT_MS = 1500;

const FATAL: Record<string, string> = {
  'not-allowed': 'Sem permissão para usar o microfone. Activa-a nas definições do browser.',
  'service-not-allowed': 'A voz não está disponível aqui. Podes escrever as ordens no menu.',
  'audio-capture': 'Não foi possível usar o microfone.',
  'language-not-supported': 'O português não está disponível para voz neste dispositivo.',
};

/** A frase já termina num valor ("… 2500", "… dois mil e quinhentos kwanzas")? */
const ENDS_WITH_PRICE =
  /(\d|\b(um|dois|duas|tres|três|quatro|cinco|seis|sete|oito|nove|dez|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos|mil|milhão|milhões))( (kz|kwanzas?|akz|paus?|cada))?[.!]?$/i;

function silenceFor(text: string, mode: TurnMode): number {
  const clean = joinThousands(text.trim());
  if (ENDS_WITH_PRICE.test(clean)) return SILENCE_AFTER_PRICE_MS;
  if (mode === 'price') return SILENCE_OTHER_MS;
  // Só palavras (um nome, ou uma ordem a meio): dar tempo para o preço
  return /\d/.test(clean) ? SILENCE_OTHER_MS : SILENCE_AFTER_NAME_MS;
}

interface Turn {
  mode: TurnMode;
  auto: boolean;
  /** O reconhecedor confirmou que arrancou (eventos antes disto são de uma vez anterior). */
  started: boolean;
  stopping: boolean;
  done: boolean;
  finals: string[];
  interim: string;
}

const fullText = (turn: Turn) => [...turn.finals, turn.interim].join(' ').replace(/\s+/g, ' ').trim();

/** Junta um resultado final sem repetir (o Chrome no Android às vezes devolve o texto acumulado). */
function addFinal(turn: Turn, text: string) {
  const previous = turn.finals.join(' ');
  if (previous && text.startsWith(previous)) turn.finals = [text];
  else if (!previous.endsWith(text)) turn.finals.push(text);
}

export function useVoiceTurn(handlers: VoiceTurnHandlers, lang = 'pt-PT'): VoiceTurn {
  const available = useSpeechAvailable();
  const [owner] = useState(() => Symbol('voice-turn'));
  const [state, setState] = useState<TurnState>('idle');
  const [mode, setMode] = useState<TurnMode>('any');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);

  const turn = useRef<Turn | null>(null);
  /**
   * Reconhecedores abertos (start sem 'end'). Na web cada start() cria um novo e os eventos
   * não dizem de qual vêm: um 'end' com outro ainda aberto é do anterior e não pode terminar este.
   */
  const open = useRef(0);
  const timers = useRef<Record<'silence' | 'noSpeech' | 'max' | 'start' | 'end', ReturnType<typeof setTimeout> | null>>({
    silence: null,
    noSpeech: null,
    max: null,
    start: null,
    end: null,
  });
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  const mine = () => recognizerOwner.current === owner;

  const clear = useCallback((...names: (keyof typeof timers.current)[]) => {
    for (const name of names.length ? names : (Object.keys(timers.current) as (keyof typeof timers.current)[])) {
      const timer = timers.current[name];
      if (timer) clearTimeout(timer);
      timers.current[name] = null;
    }
  }, []);

  /** Entrega a frase (uma só vez) e volta a "à espera". */
  const deliver = useCallback(() => {
    const current = turn.current;
    if (!current || current.done) return;
    current.done = true;
    turn.current = null;
    clear();
    setInterim('');
    setState('idle');
    handlersRef.current.onPhrase(fullText(current), current.mode, current.auto);
  }, [clear]);

  /** Pede ao reconhecedor para parar e espera o resultado final. */
  const finish = useCallback(() => {
    const current = turn.current;
    if (!current || current.done || current.stopping) return;
    current.stopping = true;
    clear('silence', 'noSpeech', 'max', 'start');
    setState('processing');
    try {
      if (mine()) ExpoSpeechRecognitionModule.stop();
    } catch {
      // ignorar: o temporizador entrega o que houver
    }
    timers.current.end = setTimeout(deliver, END_WAIT_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clear, deliver]);

  /** Desligar sem entregar (fechar o modo, sair da app). */
  const cancel = useCallback(() => {
    const current = turn.current;
    if (current) current.done = true;
    turn.current = null;
    clear();
    setInterim('');
    setState('idle');
    if (mine()) {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // ignorar
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clear]);

  /** Falhou o arranque: numa vez automática, pedir um toque; num toque, mostrar o erro. */
  const failStart = useCallback(
    (message?: string) => {
      const current = turn.current;
      if (!current) return;
      const auto = current.auto;
      cancel();
      // Sem toque e sem erro grave: o sistema só quer um toque
      if (auto && !message) handlersRef.current.onRefused?.();
      else setError(message ?? 'O microfone não arrancou. Toca no agente para tentar outra vez.');
    },
    [cancel]
  );

  const begin = useCallback(
    (next: Turn) => {
      turn.current = next;
      recognizerOwner.current = owner;
      setMode(next.mode);
      setError(null);
      setInterim('');
      setState('starting');
      try {
        open.current += 1;
        ExpoSpeechRecognitionModule.start({
          lang,
          interimResults: true,
          maxAlternatives: 1,
          // Contínuo: uma pausa a meio ("arroz… 2500") não corta a frase; quem decide o fim somos nós
          continuous: true,
          androidIntentOptions: {
            EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 3000,
            EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 3000,
          },
        });
      } catch {
        open.current = Math.max(0, open.current - 1);
        failStart(next.auto ? undefined : 'Não foi possível ligar o microfone.');
        return;
      }
      timers.current.start = setTimeout(() => {
        if (turn.current === next && !next.started) failStart();
      }, START_TIMEOUT_MS);
      timers.current.noSpeech = setTimeout(() => {
        if (turn.current === next) finish();
      }, NO_SPEECH_MS);
      timers.current.max = setTimeout(() => {
        if (turn.current === next) finish();
      }, MAX_TURN_MS);
    },
    [failStart, finish, lang, owner]
  );

  const listen = useCallback(
    (nextMode: TurnMode = 'any', options: { auto?: boolean } = {}) => {
      if (!available) {
        setError('A voz não está disponível neste browser. Podes escrever as ordens no menu.');
        return;
      }
      if (turn.current) return;
      // Nunca ouvir enquanto a app fala
      void speechOut.stop();
      if (recognizerOwner.current && recognizerOwner.current !== owner) {
        try {
          ExpoSpeechRecognitionModule.abort();
        } catch {
          // ignorar
        }
      }
      const next: Turn = {
        mode: nextMode,
        auto: !!options.auto,
        started: false,
        stopping: false,
        done: false,
        finals: [],
        interim: '',
      };
      if (Platform.OS === 'web') {
        // No browser o start() tem de acontecer já, dentro do toque (sem await antes)
        begin(next);
        return;
      }
      turn.current = next;
      setState('starting');
      void ExpoSpeechRecognitionModule.requestPermissionsAsync().then(({ granted }) => {
        if (turn.current !== next) return;
        turn.current = null;
        if (granted) begin(next);
        else {
          setState('idle');
          setError(FATAL['not-allowed']);
        }
      });
    },
    [available, begin, owner]
  );

  useSpeechRecognitionEvent('start', () => {
    const current = turn.current;
    if (!mine() || !current || current.done) return;
    current.started = true;
    clear('start');
    setState((value) => (value === 'hearing' ? value : 'listening'));
  });

  useSpeechRecognitionEvent('result', (event) => {
    const current = turn.current;
    if (!mine() || !current || current.done) return;
    const text = event.results?.[0]?.transcript?.trim() ?? '';
    if (!text) return;
    current.started = true;
    if (event.isFinal) {
      addFinal(current, text);
      current.interim = '';
    } else {
      current.interim = text;
    }
    const said = fullText(current);
    setInterim(said);
    if (current.stopping) return;
    setState('hearing');
    clear('noSpeech', 'start', 'silence');
    timers.current.silence = setTimeout(finish, silenceFor(said, current.mode));
  });

  useSpeechRecognitionEvent('end', () => {
    open.current = Math.max(0, open.current - 1);
    const current = turn.current;
    if (!mine() || !current || current.done) return;
    // Ainda há outro aberto: este 'end' é de uma vez anterior
    if (open.current > 0) return;
    deliver();
  });

  useSpeechRecognitionEvent('error', (event) => {
    const current = turn.current;
    if (!mine() || !current || current.done) return;
    const fatal = FATAL[event.error];
    if (fatal) {
      // Sem toque o browser pode recusar com 'not-allowed': é recusa, não falta de permissão
      failStart(current.auto && !current.started ? undefined : fatal);
      return;
    }
    if (event.error === 'network') setError('A voz precisa de internet. Verifica a ligação.');
    if (event.error === 'no-speech' || event.error === 'network') deliver();
    // aborted / speech-timeout / busy: o 'end' a seguir entrega
  });

  // Sair da app a meio: desliga
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status !== 'active' && turn.current) cancel();
    });
    return () => subscription.remove();
  }, [cancel]);

  useEffect(
    () => () => {
      const current = turn.current;
      if (current) current.done = true;
      turn.current = null;
      Object.values(timers.current).forEach((timer) => timer && clearTimeout(timer));
      if (recognizerOwner.current === owner) {
        try {
          ExpoSpeechRecognitionModule.abort();
        } catch {
          // ignorar
        }
        recognizerOwner.current = null;
      }
    },
    [owner]
  );

  const switchMode = useCallback(
    (nextMode: TurnMode) => {
      const current = turn.current;
      if (!current || current.done || current.stopping) return;
      current.mode = nextMode;
      current.finals = [];
      current.interim = '';
      setMode(nextMode);
      setInterim('');
      clear('silence', 'noSpeech');
      timers.current.noSpeech = setTimeout(() => {
        if (turn.current === current) finish();
      }, NO_SPEECH_MS);
    },
    [clear, finish]
  );

  return { available, state, mode, interim, error, listen, finish, cancel, switchMode };
}
