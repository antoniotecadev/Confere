/**
 * Hora em que se pode confiar para as contas do saldo (compra aberta 24 h, fim do plano antigo).
 *
 * Atrasar o relógio do telemóvel não reabre uma compra fechada:
 *  - com internet, usa-se a hora do servidor (o Firebase diz a diferença para o relógio local);
 *  - sem internet, nunca se volta para trás da hora mais alta já vista (guardada no telemóvel).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const HIGHEST_KEY = '@confere:clock_highest';
/** Grava a hora mais alta no máximo de minuto a minuto. */
const SAVE_EVERY_MS = 60 * 1000;
/** Diferenças maiores do que isto não são credíveis (ex.: leitura errada): ignoram-se. */
const MAX_OFFSET_MS = 400 * 24 * 3600 * 1000;

let serverOffset: number | null = null;
let highest = 0;
let savedHighest = 0;
let loaded: Promise<void> | null = null;

/** Lê a hora mais alta guardada (chamar ao arrancar; as contas antes disso usam o relógio). */
export function loadClock(): Promise<void> {
  loaded ??= AsyncStorage.getItem(HIGHEST_KEY)
    .then((value) => {
      const stored = Number(value);
      if (stored > highest) highest = savedHighest = stored;
    })
    .catch(() => {});
  return loaded;
}

function remember(value: number) {
  highest = value;
  if (Math.abs(value - savedHighest) >= SAVE_EVERY_MS) {
    savedHighest = value;
    void AsyncStorage.setItem(HIGHEST_KEY, String(value)).catch(() => {});
  }
}

/**
 * Diferença entre o servidor e o relógio local (ms). Com ela, a hora do servidor passa a mandar,
 * mesmo para baixo: corrige um relógio que tenha estado adiantado.
 */
export function setServerOffset(offset: number) {
  if (!Number.isFinite(offset) || Math.abs(offset) > MAX_OFFSET_MS) return;
  serverOffset = offset;
  const serverNow = Date.now() + offset;
  highest = serverNow;
  savedHighest = 0;
  remember(serverNow);
}

/** Agora, para as contas: a hora do servidor se for conhecida; nunca antes da mais alta já vista. */
export function trustedNow(): number {
  const local = Date.now() + (serverOffset ?? 0);
  if (local > highest) {
    remember(local);
    return local;
  }
  return highest;
}

/** O relógio do telemóvel está atrasado em relação ao que já se viu? (para avisar) */
export function clockBehindBy(): number {
  return Math.max(0, highest - (Date.now() + (serverOffset ?? 0)));
}
