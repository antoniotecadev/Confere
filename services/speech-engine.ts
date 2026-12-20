import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';

/**
 * Motor de reconhecimento de voz para "segurar e falar".
 *
 * Web (Safari/Chrome): usa UM SÓ reconhecedor do browser, sempre o mesmo. Criar um novo a cada
 * frase (como faz o módulo do Expo na web) faz o iPhone deixar de ouvir ao fim de 1 ou 2 frases.
 * Também nunca se chama start() antes de chegar o 'end' da vez anterior.
 *
 * App nativa: usa o módulo do Expo (o sistema gere o microfone).
 *
 * Cada vez entrega o texto COMPLETO dito desde o start (já juntando as partes), para quem usa
 * não ter de se preocupar com resultados parciais, finais ou repetidos.
 */

export interface EngineHandlers {
  onStart: () => void;
  /** Texto completo desta vez; `stable` = sem partes provisórias por confirmar. */
  onText: (text: string, stable: boolean) => void;
  onEnd: () => void;
  onError: (code: string) => void;
}

export interface SpeechEngine {
  available: () => boolean;
  /** Está entre start e end (não se pode começar outra vez antes do 'end'). */
  readonly busy: boolean;
  start: (lang: string, handlers: EngineHandlers) => void;
  /** Chama `callback` quando a vez actual acabar (logo, se já estiver livre). */
  whenIdle: (callback: () => void) => void;
  stop: () => void;
  abort: () => void;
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

// ── Web ────────────────────────────────────────────────────────────────────

interface WebRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
}

function createWebEngine(): SpeechEngine {
  let recognition: WebRecognition | null = null;
  let handlers: EngineHandlers | null = null;
  let busy = false;
  let idleWaiters: (() => void)[] = [];
  const flushIdle = () => {
    const waiting = idleWaiters;
    idleWaiters = [];
    waiting.forEach((callback) => callback());
  };

  const Ctor = () => {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as Record<string, unknown>;
    return (w.webkitSpeechRecognition ?? w.SpeechRecognition ?? null) as (new () => WebRecognition) | null;
  };

  const get = (): WebRecognition | null => {
    if (recognition) return recognition;
    const C = Ctor();
    if (!C) return null;
    const r = new C();
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onstart = () => handlers?.onStart();
    r.onresult = (event) => {
      const finals: string[] = [];
      let interim = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? '';
        if (result.isFinal) finals.push(transcript);
        else interim += ` ${transcript}`;
      }
      const text = joinParts([...finals, interim]);
      handlers?.onText(text, !interim.trim());
    };
    r.onerror = (event) => handlers?.onError(event.error);
    r.onend = () => {
      busy = false;
      handlers?.onEnd();
      flushIdle();
    };
    recognition = r;
    return r;
  };

  return {
    available: () => !!Ctor(),
    get busy() {
      return busy;
    },
    whenIdle(callback) {
      if (!busy) callback();
      else idleWaiters.push(callback);
    },
    start(lang, next) {
      const r = get();
      if (!r) throw new Error('unavailable');
      handlers = next;
      r.lang = lang;
      r.start(); // lança erro se ainda estiver a correr
      busy = true;
    },
    stop() {
      recognition?.stop();
    },
    abort() {
      recognition?.abort();
    },
  };
}

// ── Nativo ─────────────────────────────────────────────────────────────────

function createNativeEngine(): SpeechEngine {
  let handlers: EngineHandlers | null = null;
  let busy = false;
  let finals: string[] = [];
  let subscribed = false;
  let idleWaiters: (() => void)[] = [];
  const flushIdle = () => {
    const waiting = idleWaiters;
    idleWaiters = [];
    waiting.forEach((callback) => callback());
  };

  const subscribe = () => {
    if (subscribed) return;
    subscribed = true;
    ExpoSpeechRecognitionModule.addListener('start', () => handlers?.onStart());
    ExpoSpeechRecognitionModule.addListener('result', (event) => {
      const transcript = event.results?.[0]?.transcript ?? '';
      if (event.isFinal) {
        finals.push(transcript);
        handlers?.onText(joinParts(finals), true);
      } else {
        handlers?.onText(joinParts([...finals, transcript]), false);
      }
    });
    ExpoSpeechRecognitionModule.addListener('error', (event) => handlers?.onError(event.error));
    ExpoSpeechRecognitionModule.addListener('end', () => {
      busy = false;
      handlers?.onEnd();
      flushIdle();
    });
  };

  return {
    available: () => {
      try {
        return ExpoSpeechRecognitionModule.isRecognitionAvailable();
      } catch {
        return false;
      }
    },
    get busy() {
      return busy;
    },
    whenIdle(callback) {
      if (!busy) callback();
      else idleWaiters.push(callback);
    },
    start(lang, next) {
      subscribe();
      handlers = next;
      finals = [];
      busy = true;
      ExpoSpeechRecognitionModule.start({
        lang,
        interimResults: true,
        maxAlternatives: 1,
        continuous: true,
        // Enquanto o dedo estiver no botão, uma pausa não acaba a frase
        androidIntentOptions: {
          EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 10000,
          EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 10000,
        },
      });
    },
    stop() {
      ExpoSpeechRecognitionModule.stop();
    },
    abort() {
      ExpoSpeechRecognitionModule.abort();
    },
  };
}

let engine: SpeechEngine | null = null;
export function getSpeechEngine(): SpeechEngine {
  engine ??= Platform.OS === 'web' ? createWebEngine() : createNativeEngine();
  return engine;
}

export const requestMicPermission = async (): Promise<boolean> => {
  if (Platform.OS === 'web') return true;
  const { granted } = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
  return granted;
};
