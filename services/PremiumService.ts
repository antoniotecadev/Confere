/**
 * Saldo de compras ("Carregar compras").
 *
 * 1 compra = 1 ida ao supermercado (1 carrinho), gasta ao pôr o 1.º produto num carrinho novo.
 *
 * Onde fica cada coisa:
 *  - Servidor (manda sempre): `users/<ID>/remaining` (saldo). Só o admin o aumenta; a app só o pode
 *    criar uma vez com as compras grátis e baixar de 1 em 1 (regras do Firebase). Cada compra gasta
 *    fica em `usage/<ID>/<carrinho>`.
 *  - Telemóvel: o último estado do servidor e as compras gastas sem internet (por enviar). O saldo
 *    mostrado é o do servidor menos as que faltam enviar, por isso funciona sem rede.
 *
 * Quem pagou o antigo plano por período mantém o acesso ilimitado até à data de fim.
 *
 * Proteção: o admin pode suspender uma conta (com motivo), e a suspensão fica guardada no
 * telemóvel (vale sem internet). As contas de tempo usam a hora do servidor (utils/clock.ts).
 * A app grava `lastSeenAt` no máximo de hora a hora, para o painel saber quando foi vista.
 */
import { AppState, Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { get, increment, push, ref, serverTimestamp, set, update } from 'firebase/database';

import { database } from '@/config/firebaseConfig';
import { FREE_PURCHASES, MAX_PURCHASES, MIN_PURCHASES, priceOf } from '@/constants/credits';
import { isOnline, withTimeout } from '@/services/network';
import { loadClock, setServerOffset, trustedNow } from '@/utils/clock';
import * as SecureStore from '@/services/secure-storage';
import { getExpoPushToken } from './NotificationService';
import { UserService } from './UserService';

const STATUS_KEY = 'confere_credits_status';
const PENDING_KEY = 'confere_credits_pending';
/** Estado do antigo plano por período (versões anteriores): lido uma vez para a transição. */
const LEGACY_STATUS_KEY = 'confere_premium_status';
const FIREBASE_TIMEOUT_MS = 8000;
/** Intervalo mínimo entre duas verificações automáticas no servidor. */
const MIN_SYNC_GAP_MS = 60 * 1000;
/** Com a app aberta, volta a verificar de tempos a tempos. */
const SYNC_EVERY_MS = 30 * 60 * 1000;
/** "Última vez visto": no máximo uma escrita por hora. */
const SEEN_EVERY_MS = 60 * 60 * 1000;
const LAST_SEEN_KEY = 'confere_last_seen_write';
/** setTimeout não aceita mais do que ~24,8 dias. */
const MAX_TIMER_MS = 2 ** 31 - 1;

export interface PaymentInfo {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  /** Compras pedidas pelo cliente (carregamentos); null nos pagamentos antigos por período. */
  compras: number | null;
  /** Compras carregadas pelo admin (pode ser diferente do pedido, depois de conferir o comprovativo). */
  credited: number | null;
  amount: number;
  /** Valor que o admin confirmou ter recebido, quando ajustou. */
  amountReceived: number | null;
  rejectReason: string | null;
  adjustNote: string | null;
  createdAt: number;
  reviewedAt: number | null;
  durationDays: number | null;
}

/** O que o servidor disse da última vez (guardado no telemóvel). */
export interface PremiumStatus {
  /** Saldo no servidor; null = ainda não foi criado (as compras grátis ainda não foram dadas). */
  remaining: number | null;
  /** Antigo plano por período: acesso ilimitado até esta data. */
  unlimitedUntil: number | null;
  lastPayment: PaymentInfo | null;
  /** Conta suspensa pelo admin (com motivo). */
  suspended: Suspension | null;
  lastSync: number;
}

export interface Suspension {
  reason: string;
  at: number | null;
}

export type AccessMode = 'unlimited' | 'credits';

export interface Access {
  mode: AccessMode;
  /** Saldo mostrado: o do servidor menos as compras gastas que ainda não foram enviadas. */
  remaining: number;
  /** Pode começar uma compra nova (pôr o 1.º produto num carrinho novo). */
  canStart: boolean;
  /** Suspensa: não cria nem edita carrinhos (continua a ver tudo). */
  suspended: Suspension | null;
  unlimitedUntil: number | null;
  lastPayment: PaymentInfo | null;
  /** O último pagamento, se ainda estiver à espera de validação. */
  pendingPayment: PaymentInfo | null;
  /** Já se falou com o servidor pelo menos uma vez (senão o saldo é o das compras grátis). */
  synced: boolean;
  /** Última resposta do servidor (0 = nunca). */
  lastSync: number;
}

interface PendingUsage {
  cartId: string;
  at: number;
  store: string;
  /** Gasta durante o antigo plano ilimitado: regista-se, mas não desconta. */
  unlimited?: boolean;
}

export interface UsageEntry {
  cartId: string;
  at: number;
  store: string;
  unlimited: boolean;
  /** Ainda não chegou ao servidor. */
  local: boolean;
}

const EMPTY_STATUS: PremiumStatus = { remaining: null, unlimitedUntil: null, lastPayment: null, suspended: null, lastSync: 0 };

function toPayment(id: string, p: Record<string, any>): PaymentInfo {
  return {
    id,
    status: p.status === 'approved' || p.status === 'rejected' ? p.status : 'pending',
    compras: typeof p.compras === 'number' ? p.compras : null,
    credited: typeof p.creditedCompras === 'number' ? p.creditedCompras : null,
    amount: Number(p.amount) || 0,
    amountReceived: typeof p.amountReceived === 'number' ? p.amountReceived : null,
    rejectReason: p.rejectReason ?? null,
    adjustNote: p.adjustNote ?? null,
    createdAt: Number(p.createdAt) || 0,
    reviewedAt: typeof p.reviewedAt === 'number' ? p.reviewedAt : null,
    durationDays: typeof p.durationDays === 'number' ? p.durationDays : null,
  };
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await SecureStore.getItemAsync(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, JSON.stringify(value));
  } catch (error) {
    console.error('[Compras] Não foi possível guardar no telemóvel:', error);
  }
}

class PremiumServiceClass {
  private access: Access | null = null;
  private listeners = new Set<() => void>();
  private refreshing: Promise<Access> | null = null;
  private flushing: Promise<void> | null = null;
  private lastRefreshAt = 0;
  private autoSyncStarted = false;
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;
  private charging = new Map<string, Promise<{ ok: boolean; access: Access }>>();

  // ── Acesso ────────────────────────────────────────────────────────────────

  /** Último acesso calculado (null antes do primeiro cálculo). */
  peekAccess(): Access | null {
    return this.access;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setAccess(access: Access) {
    this.access = access;
    this.listeners.forEach((listener) => listener());
    // O plano antigo acaba mesmo com a app aberta e sem internet
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    if (access.unlimitedUntil) {
      const wait = Math.min(MAX_TIMER_MS, Math.max(1000, access.unlimitedUntil - trustedNow() + 1000));
      this.expiryTimer = setTimeout(() => void this.getAccess({ refresh: false }), wait);
    }
  }

  private compute(status: PremiumStatus, pending: PendingUsage[]): Access {
    const now = trustedNow();
    const unlimitedUntil = status.unlimitedUntil && status.unlimitedUntil > now ? status.unlimitedUntil : null;
    const spentOffline = pending.filter((usage) => !usage.unlimited).length;
    const remaining = Math.max(0, (status.remaining ?? FREE_PURCHASES) - spentOffline);
    const mode: AccessMode = unlimitedUntil ? 'unlimited' : 'credits';
    return {
      mode,
      remaining,
      canStart: !status.suspended && (mode === 'unlimited' || remaining > 0),
      suspended: status.suspended,
      unlimitedUntil,
      lastPayment: status.lastPayment,
      pendingPayment: status.lastPayment?.status === 'pending' ? status.lastPayment : null,
      synced: status.lastSync > 0,
      lastSync: status.lastSync,
    };
  }

  private async localStatus(): Promise<PremiumStatus> {
    const stored = await readJson<PremiumStatus | null>(STATUS_KEY, null);
    if (stored) return { ...EMPTY_STATUS, ...stored };
    // Transição: quem tinha o antigo plano por período guardado continua ilimitado até ao fim
    const legacy = await readJson<{ isPremium?: boolean; status?: string; expiresAt?: number } | null>(LEGACY_STATUS_KEY, null);
    const until = legacy?.isPremium && legacy.status === 'approved' && legacy.expiresAt ? legacy.expiresAt : null;
    return { ...EMPTY_STATUS, unlimitedUntil: until };
  }

  private pendingUsage(): Promise<PendingUsage[]> {
    return readJson<PendingUsage[]>(PENDING_KEY, []);
  }

  /**
   * Calcula o acesso: primeiro com os dados do telemóvel (instantâneo, funciona offline); com
   * `refresh`, acerta com o servidor (envia as compras gastas e lê o saldo), com limite de tempo.
   */
  async getAccess({ refresh = true }: { refresh?: boolean } = {}): Promise<Access> {
    await loadClock();
    const local = this.compute(await this.localStatus(), await this.pendingUsage());
    this.setAccess(local);
    if (!refresh) return local;
    if (!this.refreshing) {
      this.lastRefreshAt = Date.now();
      this.refreshing = this.refreshFromServer().finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  private async refreshFromServer(): Promise<Access> {
    if (await isOnline()) {
      try {
        const status = await withTimeout(this.fetchStatus(), FIREBASE_TIMEOUT_MS, 'saldo de compras');
        await writeJson(STATUS_KEY, status);
        await withTimeout(this.flush(), FIREBASE_TIMEOUT_MS * 2, 'enviar compras gastas');
        // "Visto" só para quem já tem ficha (começou uma compra, tem plano antigo ou pagou)
        const after = await this.localStatus();
        if (after.remaining !== null || after.unlimitedUntil !== null || after.lastPayment !== null) void this.markSeen();
      } catch (error) {
        console.warn('[Compras] Não foi possível confirmar no servidor; a usar os dados do telemóvel.', error);
      }
    }
    const access = this.compute(await this.localStatus(), await this.pendingUsage());
    this.setAccess(access);
    return access;
  }

  /**
   * Antes de uma compra nova: se a última resposta do servidor tiver mais de `maxAgeMs`, tenta
   * confirmar (no máximo `waitMs`; sem resposta, decide com o que tem no telemóvel).
   */
  async refreshIfStale(maxAgeMs: number, waitMs: number): Promise<Access> {
    const current = this.access ?? (await this.getAccess({ refresh: false }));
    if (trustedNow() - current.lastSync < maxAgeMs || Date.now() - this.lastRefreshAt < MIN_SYNC_GAP_MS) return current;
    if (!(await isOnline())) return current;
    return Promise.race([this.getAccess(), new Promise<Access>((resolve) => setTimeout(() => resolve(this.access ?? current), waitMs))]);
  }

  /** "Última vez visto" (no máximo de hora a hora). Silencioso. */
  private async markSeen(): Promise<void> {
    try {
      const last = Number(await SecureStore.getItemAsync(LAST_SEEN_KEY));
      if (Date.now() - last < SEEN_EVERY_MS && last <= Date.now()) return;
      const userId = await UserService.getUserId();
      await set(ref(database, `users/${userId}/lastSeenAt`), serverTimestamp());
      await SecureStore.setItemAsync(LAST_SEEN_KEY, String(Date.now()));
    } catch (error) {
      console.warn('[Compras] "Última vez visto" falhou:', error);
    }
  }

  /**
   * Verificações automáticas: ao voltar à app, quando a internet volta e de 30 em 30 minutos com a
   * app aberta (no mínimo 1 minuto entre elas). Usa leituras rápidas, nunca ligações permanentes
   * (o plano grátis do Firebase só aceita 100 ligações em simultâneo).
   */
  startAutoSync(): () => void {
    if (this.autoSyncStarted) return () => {};
    this.autoSyncStarted = true;
    const maybeRefresh = () => {
      if (Date.now() - this.lastRefreshAt >= MIN_SYNC_GAP_MS) void this.getAccess();
    };
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') maybeRefresh();
    });
    const timer = setInterval(maybeRefresh, SYNC_EVERY_MS);
    let wasOnline = true;
    const unsubscribeNet =
      Platform.OS === 'web'
        ? (() => {
            window.addEventListener('online', maybeRefresh);
            return () => window.removeEventListener('online', maybeRefresh);
          })()
        : NetInfo.addEventListener((state) => {
            const online = state.isConnected !== false && state.isInternetReachable !== false;
            if (online && !wasOnline) maybeRefresh();
            wasOnline = online;
          });
    return () => {
      appState.remove();
      clearInterval(timer);
      unsubscribeNet();
      this.autoSyncStarted = false;
    };
  }

  /** Lê o saldo e o último pagamento no servidor. */
  private async fetchStatus(): Promise<PremiumStatus> {
    const userId = await UserService.getUserId();
    const [userSnap, paymentsSnap, offsetSnap] = await Promise.all([
      get(ref(database, `users/${userId}`)),
      get(ref(database, `payments/${userId}`)),
      get(ref(database, '.info/serverTimeOffset')).catch(() => null),
    ]);
    // Hora do servidor: atrasar o relógio do telemóvel não reabre compras fechadas
    if (typeof offsetSnap?.val() === 'number') setServerOffset(offsetSnap.val());
    const now = trustedNow();
    const user = userSnap.val() ?? {};
    const payments = Object.entries((paymentsSnap.val() ?? {}) as Record<string, Record<string, any>>)
      .map(([id, p]) => toPayment(id, p))
      .sort((a, b) => b.createdAt - a.createdAt);
    const unlimitedUntil =
      user.isPremium && user.status === 'approved' && typeof user.expiresAt === 'number' && user.expiresAt > now
        ? user.expiresAt
        : null;
    return {
      remaining: typeof user.remaining === 'number' ? user.remaining : null,
      unlimitedUntil,
      lastPayment: payments[0] ?? null,
      suspended: user.suspended === true ? { reason: String(user.suspendReason ?? ''), at: typeof user.suspendedAt === 'number' ? user.suspendedAt : null } : null,
      lastSync: now,
    };
  }

  /**
   * Envia ao servidor as compras gastas no telemóvel. Cada uma desconta 1 no saldo e fica
   * registada em `usage`, na mesma escrita. A ficha (o saldo com as compras grátis) só é criada
   * quando há a 1.ª compra para enviar: quem abre a app só para ver não aparece no painel.
   */
  private flush(): Promise<void> {
    this.flushing ??= this.flushNow().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async flushNow(): Promise<void> {
    const userId = await UserService.getUserId();
    const remainingRef = ref(database, `users/${userId}/remaining`);
    const readRemaining = async (): Promise<number> => {
      const value = (await get(remainingRef)).val();
      if (typeof value === 'number') return value;
      // As compras grátis: as regras só deixam criar o saldo uma vez, com este valor
      // (e a data em que o cliente apareceu, para o painel)
      await update(ref(database), {
        [`users/${userId}/remaining`]: FREE_PURCHASES,
        [`users/${userId}/createdAt`]: serverTimestamp(),
      }).catch(() => set(remainingRef, FREE_PURCHASES));
      return FREE_PURCHASES;
    };

    let pending = await this.pendingUsage();
    if (!pending.length && typeof (await get(remainingRef)).val() !== 'number') return;
    let remaining = await readRemaining();
    for (const usage of [...pending]) {
      const usagePath = `usage/${userId}/${usage.cartId}`;
      if (!(await get(ref(database, usagePath))).exists()) {
        // Desconta com increment(-1): se o admin carregar ao mesmo tempo, nenhuma escrita apaga a outra
        const write = (pays: boolean) =>
          update(ref(database), {
            [usagePath]: {
              at: serverTimestamp(),
              clientAt: usage.at,
              store: usage.store.slice(0, 60),
              ...(usage.unlimited ? { unlimited: true } : null),
              // Gasta sem internet quando o saldo já tinha acabado no servidor (ex.: corrigido pelo admin)
              ...(!usage.unlimited && !pays ? { unpaid: true } : null),
            },
            ...(pays ? { [`users/${userId}/remaining`]: increment(-1) } : null),
            [`users/${userId}/lastUsageAt`]: serverTimestamp(),
          });
        const pays = !usage.unlimited && remaining > 0;
        try {
          await write(pays);
        } catch (error) {
          if (!pays) throw error;
          // O saldo mudou entretanto: volta a ler e tenta uma vez
          remaining = await readRemaining();
          await write(remaining > 0);
        }
      }
      pending = pending.filter((item) => item.cartId !== usage.cartId);
      await writeJson(PENDING_KEY, pending);
      remaining = await readRemaining();
    }

    const status = await this.localStatus();
    await writeJson(STATUS_KEY, { ...status, remaining, lastSync: Date.now() });
  }

  /**
   * Gasta 1 compra neste carrinho (ao pôr o 1.º produto). Funciona sem internet: desconta no
   * telemóvel e envia depois. Devolve `ok: false` se não houver saldo.
   */
  chargeCart(cartId: string, store: string): Promise<{ ok: boolean; access: Access }> {
    // Duas acções seguidas no mesmo carrinho (ex.: voz) gastam uma só compra
    const running = this.charging.get(cartId);
    if (running) return running;
    const task = this.chargeCartNow(cartId, store).finally(() => this.charging.delete(cartId));
    this.charging.set(cartId, task);
    return task;
  }

  private async chargeCartNow(cartId: string, store: string): Promise<{ ok: boolean; access: Access }> {
    const status = await this.localStatus();
    const pending = await this.pendingUsage();
    const current = this.compute(status, pending);
    if (pending.some((usage) => usage.cartId === cartId)) return { ok: true, access: current };
    if (!current.canStart) return { ok: false, access: current };

    const next = [...pending, { cartId, at: trustedNow(), store, ...(current.mode === 'unlimited' ? { unlimited: true } : null) }];
    await writeJson(PENDING_KEY, next);
    const access = this.compute(status, next);
    this.setAccess(access);
    // Envia já, se houver internet (sem esperar)
    void isOnline().then((online) => {
      if (online) void this.flush().then(() => this.getAccess({ refresh: false })).catch(() => {});
    });
    return { ok: true, access };
  }

  /** Botão "Actualizar" do ecrã das compras: lança erro se não conseguir falar com o servidor. */
  async syncStatus(): Promise<Access> {
    const status = await withTimeout(this.fetchStatus(), FIREBASE_TIMEOUT_MS, 'saldo de compras');
    await writeJson(STATUS_KEY, status);
    await withTimeout(this.flush(), FIREBASE_TIMEOUT_MS * 2, 'enviar compras gastas');
    return this.getAccess({ refresh: false });
  }

  /** Histórico do servidor: carregamentos e compras gastas (mais as que faltam enviar). */
  async getHistory(): Promise<{ payments: PaymentInfo[]; usage: UsageEntry[]; offline: boolean }> {
    const userId = await UserService.getUserId();
    const pending = await this.pendingUsage();
    const local: UsageEntry[] = pending.map((usage) => ({ ...usage, unlimited: !!usage.unlimited, local: true }));
    if (!(await isOnline())) return { payments: [], usage: local, offline: true };
    let paymentsSnap, usageSnap;
    try {
      [paymentsSnap, usageSnap] = await withTimeout(
        Promise.all([get(ref(database, `payments/${userId}`)), get(ref(database, `usage/${userId}`))]),
        FIREBASE_TIMEOUT_MS,
        'histórico'
      );
    } catch (error) {
      console.warn('[Compras] Histórico do servidor indisponível:', error);
      return { payments: [], usage: local, offline: true };
    }
    const payments = Object.entries((paymentsSnap.val() ?? {}) as Record<string, Record<string, any>>)
      .map(([id, p]) => toPayment(id, p))
      .sort((a, b) => b.createdAt - a.createdAt);
    const remote = Object.entries((usageSnap.val() ?? {}) as Record<string, Record<string, any>>).map(([cartId, u]) => ({
      cartId,
      at: Number(u.at) || Number(u.clientAt) || 0,
      store: String(u.store ?? ''),
      unlimited: !!u.unlimited,
      local: false,
    }));
    const usage = [...local.filter((l) => !remote.some((r) => r.cartId === l.cartId)), ...remote].sort((a, b) => b.at - a.at);
    return { payments, usage, offline: false };
  }

  /** Há um carregamento à espera de validação? (lança erro se não conseguir saber) */
  async hasPendingPayment(): Promise<boolean> {
    const userId = await UserService.getUserId();
    const snapshot = await withTimeout(get(ref(database, `payments/${userId}`)), FIREBASE_TIMEOUT_MS, 'pagamentos pendentes');
    const payments = (snapshot.val() ?? {}) as Record<string, { status?: string }>;
    return Object.values(payments).some((payment) => payment.status === 'pending');
  }

  /**
   * Regista um carregamento de `compras` (o admin confere-o com o comprovativo e aprova, ajusta ou
   * recusa). O pagamento e o índice do painel ficam gravados de uma só vez.
   */
  async submitPayment(compras: number): Promise<{ success: boolean; paymentId?: string; message?: string }> {
    const offlineMessage =
      'Não foi possível enviar. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta outra vez.';
    if (!Number.isInteger(compras) || compras < MIN_PURCHASES || compras > MAX_PURCHASES) {
      return { success: false, message: `Escolhe entre ${MIN_PURCHASES} e ${MAX_PURCHASES} compras.` };
    }
    if (!(await isOnline())) return { success: false, message: offlineMessage };
    try {
      const userId = await UserService.getUserId();
      if (await this.hasPendingPayment()) {
        return {
          success: false,
          message: 'Já tens um carregamento à espera de validação. Aguarda a resposta antes de enviar outro.',
        };
      }
      const deviceInfo = await UserService.getDeviceInfo();
      // O token da app nativa vai com o pagamento: a app não escreve no perfil, e o admin lê-o daqui
      const pushToken = await getExpoPushToken();
      const amount = priceOf(compras);
      const paymentId = push(ref(database, `payments/${userId}`)).key!;
      const payment: Record<string, unknown> = { compras, amount, deviceInfo, status: 'pending', createdAt: serverTimestamp() };
      const indexEntry: Record<string, unknown> = { userId, compras, amount, status: 'pending', createdAt: serverTimestamp() };
      if (pushToken) {
        payment.pushToken = pushToken;
        indexEntry.pushToken = pushToken;
      }
      await withTimeout(
        update(ref(database), {
          [`payments/${userId}/${paymentId}`]: payment,
          [`payments_index/${paymentId}`]: indexEntry,
        }),
        FIREBASE_TIMEOUT_MS * 2,
        'enviar pagamento'
      );
      void this.getAccess();
      return { success: true, paymentId };
    } catch (error) {
      console.error('[Compras] Erro ao enviar o carregamento:', error);
      return { success: false, message: offlineMessage };
    }
  }

  /**
   * Depois de restaurar uma cópia de segurança com outro ID: esquece o estado do ID anterior
   * (as compras gastas por enviar passam para o ID restaurado).
   */
  async resetForNewUser(): Promise<void> {
    await SecureStore.deleteItemAsync(STATUS_KEY).catch(() => {});
    await SecureStore.deleteItemAsync(LEGACY_STATUS_KEY).catch(() => {});
    await this.getAccess();
  }
}

export const PremiumService = new PremiumServiceClass();
