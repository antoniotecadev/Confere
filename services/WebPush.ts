/**
 * Notificações na versão web (PWA): lembretes dos dias de compras e avisos dos carregamentos
 * (e, no painel admin, o aviso de cada pagamento novo).
 *
 * O browser não agenda notificações; quem as envia é o Worker em workers/push (Cloudflare).
 * Aqui o telemóvel pede autorização, cria a subscrição Web Push e entrega-a ao Worker.
 *
 * Na app nativa nada disto se usa (lá as notificações são do expo-notifications).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { PUSH_SERVER_URL, VAPID_PUBLIC_KEY } from '@/constants/push';
import { isOnline, withTimeout } from '@/services/network';
import { UserService } from '@/services/UserService';
import { isIOSWeb, isStandalone } from '@/utils/browser';
import { NO_INTERNET } from '@/utils/offline-message';

export type WebPushState =
  /** App nativa, browser sem Web Push, ou o servidor ainda não está configurado. */
  | 'unavailable'
  /** iPhone/iPad no browser: só recebe notificações depois de instalar no ecrã principal. */
  | 'install'
  /** A pessoa bloqueou as notificações deste site. */
  | 'denied'
  | 'off'
  | 'on';

/** Última vez que a subscrição foi entregue ao servidor (e com que ID da app). */
const SYNC_KEY = '@confere_webpush_sync';
const SYNC_EVERY_MS = 7 * 24 * 3600 * 1000;
const TIMEOUT_MS = 15_000;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

/** Avisa quando o estado muda (ligar/desligar noutro ecrã). */
export function subscribeWebPush(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function supported(): boolean {
  return (
    Platform.OS === 'web' &&
    !!PUSH_SERVER_URL &&
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** A subscrição actual deste browser, se for da nossa chave VAPID. */
async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await withTimeout(navigator.serviceWorker.ready, 10_000, 'service worker');
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return null;
  const key = subscription.options?.applicationServerKey;
  if (key) {
    const ours = keyBytes(VAPID_PUBLIC_KEY);
    const theirs = new Uint8Array(key);
    if (theirs.length !== ours.length || theirs.some((byte, i) => byte !== ours[i])) {
      // Chave antiga (o servidor mudou de chave): esta subscrição já não serve
      await subscription.unsubscribe().catch(() => {});
      return null;
    }
  }
  return subscription;
}

async function post(path: string, body: unknown, token?: string): Promise<Response> {
  return withTimeout(
    fetch(`${PUSH_SERVER_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : null) },
      body: JSON.stringify(body),
    }),
    TIMEOUT_MS,
    path
  );
}

async function register(subscription: PushSubscription): Promise<void> {
  const userId = await UserService.getUserId();
  const response = await post('/subscribe', { userId, subscription: subscription.toJSON() });
  if (!response.ok) throw new Error(`subscribe ${response.status}`);
  await AsyncStorage.setItem(SYNC_KEY, JSON.stringify({ at: Date.now(), userId })).catch(() => {});
}

/** A subscrição deste browser; cria-a se ainda não existir (com a autorização já dada). */
async function obtainSubscription(): Promise<PushSubscription> {
  const existing = await currentSubscription();
  if (existing) return existing;
  const registration = await navigator.serviceWorker.ready;
  return withTimeout(
    registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }),
    // O primeiro registo no serviço de push do browser pode demorar (rede lenta)
    45_000,
    'subscrever'
  );
}

export async function getWebPushState(): Promise<WebPushState> {
  if (Platform.OS !== 'web' || !PUSH_SERVER_URL || typeof window === 'undefined') return 'unavailable';
  // No iPhone o Web Push só existe na app instalada (iOS 16.4 ou mais recente)
  if (isIOSWeb() && !isStandalone()) return 'install';
  if (!supported()) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  try {
    return (await currentSubscription()) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

/**
 * Liga as notificações. Tem de ser chamada directamente de um toque: o iPhone só mostra o pedido
 * de autorização nesse momento (por isso o pedido é o primeiro passo, antes de qualquer espera).
 */
export async function enableWebPush(): Promise<{ ok: boolean; message?: string }> {
  if (!supported()) return { ok: false, message: 'Este browser não recebe notificações.' };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    emit();
    return {
      ok: false,
      message:
        permission === 'denied'
          ? 'As notificações estão bloqueadas. Autoriza-as nas definições do site, no browser.'
          : 'Não autorizaste as notificações.',
    };
  }
  if (!(await isOnline())) return { ok: false, message: `${NO_INTERNET} Depois tenta outra vez.` };
  try {
    await register(await obtainSubscription());
    emit();
    return { ok: true };
  } catch (error) {
    console.warn('[WebPush] Não foi possível ligar:', error);
    emit();
    return {
      ok: false,
      message: 'Não foi possível ligar as notificações. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta outra vez.',
    };
  }
}

export async function disableWebPush(): Promise<void> {
  if (!supported()) return;
  try {
    const subscription = await currentSubscription();
    if (subscription) {
      // Primeiro o servidor (precisa do endpoint), depois o browser; sem rede, o browser basta:
      // o serviço de push passa a responder 410 e o servidor apaga a subscrição no envio seguinte
      await post('/unsubscribe', { endpoint: subscription.endpoint }).catch(() => {});
      await subscription.unsubscribe();
    }
    await AsyncStorage.removeItem(SYNC_KEY).catch(() => {});
  } finally {
    emit();
  }
}

/**
 * Ao abrir a app: volta a entregar a subscrição ao servidor de vez em quando (ou se o ID da app
 * mudou), para o servidor nunca ficar com uma subscrição esquecida. Silencioso.
 */
export async function syncWebPush(): Promise<void> {
  if (!supported() || Notification.permission !== 'granted') return;
  try {
    const subscription = await currentSubscription();
    if (!subscription) return;
    const userId = await UserService.getUserId();
    const saved = JSON.parse((await AsyncStorage.getItem(SYNC_KEY)) ?? 'null') as { at: number; userId: string } | null;
    if (saved && saved.userId === userId && Date.now() - saved.at < SYNC_EVERY_MS) return;
    await register(subscription);
  } catch (error) {
    console.warn('[WebPush] Sincronização falhou:', error);
  }
}

/**
 * Painel admin: pede ao servidor que avise o utilizador (Web Push e, se houver, a app nativa).
 * Devolve `false` se o servidor não está configurado ou falhou.
 */
export async function notifyUserViaServer(
  idToken: string,
  message: { userId: string; title: string; body: string; url?: string; expoToken?: string }
): Promise<boolean> {
  if (!PUSH_SERVER_URL) return false;
  try {
    const response = await post('/notify', message, idToken);
    if (!response.ok) console.warn('[WebPush] /notify respondeu', response.status);
    return response.ok;
  } catch (error) {
    console.warn('[WebPush] /notify falhou:', error);
    return false;
  }
}

// ── Painel admin: aviso de cada pagamento novo ─────────────────────────────

const ADMIN_ALERTS_KEY = '@confere_admin_payment_alerts';

/** Este browser recebe o aviso "Novo pagamento"? */
export async function getAdminAlertsState(): Promise<'unavailable' | 'denied' | 'off' | 'on'> {
  if (!supported()) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  const saved = await AsyncStorage.getItem(ADMIN_ALERTS_KEY).catch(() => null);
  if (!saved) return 'off';
  try {
    return (await currentSubscription())?.endpoint === saved ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

/**
 * Liga o aviso de pagamentos novos neste browser (a conta tem de ser admin; o servidor confirma).
 * Chamar directamente de um toque: o pedido de autorização vem primeiro, só depois o token.
 */
export async function enableAdminAlerts(getIdToken: () => Promise<string | null>): Promise<{ ok: boolean; message?: string }> {
  if (!supported()) return { ok: false, message: 'Este browser não recebe notificações.' };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, message: permission === 'denied' ? 'As notificações estão bloqueadas neste browser.' : 'Não autorizaste as notificações.' };
  }
  try {
    const token = await getIdToken();
    if (!token) return { ok: false, message: 'Sessão expirada. Entra de novo.' };
    const subscription = await obtainSubscription();
    const response = await post('/admin/subscribe', { subscription: subscription.toJSON() }, token);
    if (!response.ok) {
      return { ok: false, message: response.status === 403 ? 'Esta conta não é administradora.' : 'O servidor recusou. Tenta outra vez.' };
    }
    await AsyncStorage.setItem(ADMIN_ALERTS_KEY, subscription.endpoint).catch(() => {});
    return { ok: true };
  } catch (error) {
    console.warn('[WebPush] Aviso de pagamentos:', error);
    return { ok: false, message: 'Não foi possível ligar. Confirma se tens internet e tenta outra vez.' };
  }
}

export async function disableAdminAlerts(getIdToken: () => Promise<string | null>): Promise<void> {
  if (!supported()) return;
  const endpoint = await AsyncStorage.getItem(ADMIN_ALERTS_KEY).catch(() => null);
  if (endpoint) {
    const token = await getIdToken().catch(() => null);
    if (token) await post('/admin/unsubscribe', { endpoint }, token).catch(() => {});
  }
  await AsyncStorage.removeItem(ADMIN_ALERTS_KEY).catch(() => {});
}
