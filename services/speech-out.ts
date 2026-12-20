import * as Speech from 'expo-speech';

/**
 * Voz do agente (modo inteligente): frases curtas ditas em português.
 * Guarda o que foi dito e até quando, para o microfone não registar a própria voz da app como ordem.
 */

let enabled = true;
let speaking = false;
let voiceId: string | undefined;
let voiceLanguage = 'pt-PT';
let voicesLoaded = false;
/** Até quando ignorar o microfone (fim da fala + margem para o eco da sala). */
let quietUntil = 0;
let lastSpoken = '';
const listeners = new Set<() => void>();

const ECHO_MARGIN_MS = 700;

function emit() {
  listeners.forEach((listener) => listener());
}

/** Escolhe uma voz portuguesa: pt-PT, senão pt-BR, senão qualquer "pt". */
async function loadVoice() {
  if (voicesLoaded) return;
  voicesLoaded = true;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    const pick =
      voices.find((v) => /^pt[-_]PT/i.test(v.language)) ??
      voices.find((v) => /^pt[-_]BR/i.test(v.language)) ??
      voices.find((v) => /^pt/i.test(v.language));
    if (pick) {
      voiceId = pick.identifier;
      voiceLanguage = pick.language.replace('_', '-');
    }
  } catch {
    // Sem lista de vozes: fica a língua pt-PT e a voz por omissão do sistema
  }
}

export const speechOut = {
  get enabled() {
    return enabled;
  },
  setEnabled(value: boolean) {
    enabled = value;
    if (!value) void this.stop();
    emit();
  },
  get speaking() {
    return speaking;
  },
  /** O microfone deve ignorar o que ouve agora (a app está a falar ou acabou de falar). */
  shouldIgnoreMic() {
    return speaking || Date.now() < quietUntil;
  },
  /** O texto ouvido é a própria voz da app (eco)? */
  isEcho(heard: string) {
    if (!lastSpoken || Date.now() > quietUntil + 3000) return false;
    const clean = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
    const a = clean(heard);
    const b = clean(lastSpoken);
    return a.length > 2 && (b.includes(a) || a.includes(b));
  },
  /** Prepara a voz (chamar no toque que abre o modo: no iPhone a 1.ª fala tem de vir de um toque). */
  warmUp() {
    void loadVoice();
  },
  /** Diz uma frase. Resolve quando acaba (ou logo, se a voz estiver desligada). */
  say(text: string): Promise<void> {
    if (!enabled || !text) return Promise.resolve();
    lastSpoken = text;
    return new Promise((resolve) => {
      const done = () => {
        speaking = false;
        quietUntil = Date.now() + ECHO_MARGIN_MS;
        emit();
        resolve();
      };
      void Speech.stop();
      speaking = true;
      quietUntil = Number.MAX_SAFE_INTEGER;
      emit();
      // Segurança: alguns browsers não avisam o fim da fala
      const guard = setTimeout(done, Math.min(12000, 1500 + text.length * 90));
      const finish = () => {
        clearTimeout(guard);
        done();
      };
      Speech.speak(text, {
        language: voiceLanguage,
        voice: voiceId,
        rate: 1.05,
        pitch: 1,
        onDone: finish,
        onStopped: finish,
        onError: finish,
      });
    });
  },
  async stop() {
    try {
      await Speech.stop();
    } finally {
      if (speaking) {
        speaking = false;
        quietUntil = Date.now() + ECHO_MARGIN_MS;
        emit();
      }
    }
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/** Valor para dizer em voz alta: 2500 → "2500 kwanzas" (a voz lê "dois mil e quinhentos"). */
export function spokenKz(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `${String(rounded).replace('.', ',')} kwanzas`;
}
