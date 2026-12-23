/**
 * Painel admin: clientes (lista com filtros e páginas), suspensão, indicadores e histórico.
 *
 * Cada filtro é uma consulta do Firebase num só campo de `users` (índices em
 * firebase/database.rules.json), de 20 em 20, com cursor. Leituras pontuais (`get`), nunca
 * ligações abertas: o plano grátis do Firebase só aceita 100 ligações em simultâneo.
 */
import {
  endAt,
  endBefore,
  equalTo,
  get,
  limitToFirst,
  limitToLast,
  orderByChild,
  query,
  ref,
  serverTimestamp,
  startAfter,
  startAt,
  update,
  type QueryConstraint,
} from 'firebase/database';

import { database } from '@/config/firebaseConfig';
import { LOW_BALANCE } from '@/constants/credits';
import { withTimeout } from '@/services/network';
import { AuditLogService } from './AuditLogService';

const PAGE_SIZE = 20;
const TIMEOUT_MS = 15_000;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ClientFilter = 'all' | 'credit' | 'low' | 'empty' | 'suspended' | 'free' | 'legacy';

export const CLIENT_FILTERS: { value: ClientFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'credit', label: 'Com saldo' },
  { value: 'low', label: `Saldo baixo (≤ ${LOW_BALANCE})` },
  { value: 'empty', label: 'Sem saldo' },
  { value: 'suspended', label: 'Suspensos' },
  { value: 'free', label: 'Só grátis' },
  { value: 'legacy', label: 'Plano antigo' },
];

export interface ClientRow {
  userId: string;
  /** null = ainda não abriu a app com internet (começa com as grátis). */
  remaining: number | null;
  /** Compras carregadas por pagamentos aprovados. */
  loaded: number;
  paid: number;
  lastSeenAt: number | null;
  lastUsageAt: number | null;
  createdAt: number | null;
  suspended: boolean;
  suspendReason: string | null;
  suspendedAt: number | null;
  /** Plano antigo por período, ainda válido. */
  unlimitedUntil: number | null;
}

export interface ClientCursor {
  value: number | boolean | null;
  key: string;
}

export interface ClientsPage {
  rows: ClientRow[];
  cursor: ClientCursor | null;
  hasMore: boolean;
}

const num = (value: unknown) => (typeof value === 'number' ? value : null);

export function toClient(userId: string, u: Record<string, any>, now = Date.now()): ClientRow {
  const expiresAt = num(u.expiresAt);
  return {
    userId,
    remaining: num(u.remaining),
    loaded: num(u.loaded) ?? 0,
    paid: num(u.paid) ?? 0,
    lastSeenAt: num(u.lastSeenAt),
    lastUsageAt: num(u.lastUsageAt),
    createdAt: num(u.createdAt) ?? num(u.trialStartedAt),
    suspended: u.suspended === true,
    suspendReason: typeof u.suspendReason === 'string' ? u.suspendReason : null,
    suspendedAt: num(u.suspendedAt),
    unlimitedUntil: u.isPremium && u.status === 'approved' && expiresAt && expiresAt > now ? expiresAt : null,
  };
}

/** Em que campo ordena cada filtro, e entre que valores. `desc`: os mais recentes primeiro. */
function specFor(filter: ClientFilter, now: number): { child: string; start?: number | boolean | null; end?: number | boolean | null; desc?: boolean } {
  switch (filter) {
    case 'credit':
      return { child: 'remaining', start: 1 };
    case 'low':
      return { child: 'remaining', start: 1, end: LOW_BALANCE };
    case 'empty':
      return { child: 'remaining', start: 0, end: 0 };
    case 'suspended':
      return { child: 'suspended', start: true, end: true };
    case 'free':
      // Nunca teve um pagamento aprovado (sem `loaded`)
      return { child: 'loaded', start: null, end: null };
    case 'legacy':
      return { child: 'expiresAt', start: now };
    default:
      return { child: 'lastSeenAt', desc: true };
  }
}

/** Indicadores do Início do painel. */
export interface AdminIndicators {
  monthCompras: number;
  monthRevenue: number;
  monthAdjusted: number;
  pending: number;
  boughtThisWeek: number;
  newThisWeek: number;
  low: number;
  empty: number;
  suspended: number;
  legacy: number;
}

export interface UsageRow {
  cartId: string;
  at: number;
  store: string;
  unlimited: boolean;
  unpaid: boolean;
}

export interface AuditRow {
  id: string;
  action: string;
  adminEmail: string;
  at: number;
  details: Record<string, any> | string | null;
}

/** Segunda-feira desta semana, 00:00 (hora local). */
export function weekStart(now = new Date()): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export const monthStart = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), 1).getTime();

export class AdminClientsService {
  /** Uma página de clientes no filtro escolhido. */
  static async loadPage(filter: ClientFilter, cursor: ClientCursor | null = null): Promise<ClientsPage> {
    const now = Date.now();
    const spec = specFor(filter, now);
    const constraints: QueryConstraint[] = [orderByChild(spec.child)];
    if (spec.desc) {
      if (cursor) constraints.push(endBefore(cursor.value, cursor.key));
      constraints.push(limitToLast(PAGE_SIZE + 1));
    } else {
      constraints.push(cursor ? startAfter(cursor.value, cursor.key) : startAt(spec.start ?? null));
      if (spec.end !== undefined) constraints.push(endAt(spec.end));
      constraints.push(limitToFirst(PAGE_SIZE + 1));
    }
    const snap = await withTimeout(get(query(ref(database, 'users'), ...constraints)), TIMEOUT_MS, 'carregar clientes');
    const all: { row: ClientRow; value: ClientCursor['value'] }[] = [];
    snap.forEach((child) => {
      const value = child.val() ?? {};
      const raw = value[spec.child];
      all.push({ row: toClient(child.key!, value, now), value: raw === undefined ? null : raw });
    });
    if (spec.desc) all.reverse();
    const hasMore = all.length > PAGE_SIZE;
    const page = all.slice(0, PAGE_SIZE);
    const last = page[page.length - 1];
    // "Só grátis": sem pagamentos, e sem o plano antigo
    const rows = page.map((item) => item.row).filter((row) => filter !== 'free' || !row.unlimitedUntil);
    return { rows, hasMore, cursor: last ? { value: last.value, key: last.row.userId } : null };
  }

  /** Números do Início do painel (cada um abre a lista filtrada). */
  static async indicators(): Promise<AdminIndicators> {
    const now = Date.now();
    const week = weekStart();
    const users = ref(database, 'users');
    const count = (...constraints: QueryConstraint[]) =>
      withTimeout(get(query(users, ...constraints)), TIMEOUT_MS, 'indicadores').then((snap) => snap.size);
    const [low, empty, suspended, legacy, newThisWeek, boughtThisWeek, paymentsSnap] = await Promise.all([
      count(orderByChild('remaining'), startAt(1), endAt(LOW_BALANCE)),
      count(orderByChild('remaining'), equalTo(0)),
      count(orderByChild('suspended'), equalTo(true)),
      count(orderByChild('expiresAt'), startAt(now)),
      count(orderByChild('createdAt'), startAt(week)),
      count(orderByChild('lastUsageAt'), startAt(week)),
      withTimeout(
        get(query(ref(database, 'payments_index'), orderByChild('createdAt'), startAt(monthStart()))),
        TIMEOUT_MS,
        'pagamentos do mês'
      ),
    ]);
    let monthCompras = 0;
    let monthRevenue = 0;
    let monthAdjusted = 0;
    let pending = 0;
    paymentsSnap.forEach((child) => {
      const p = child.val() ?? {};
      if (p.status === 'pending') pending++;
      if (p.status !== 'approved') return;
      const credited = num(p.creditedCompras) ?? num(p.compras) ?? 0;
      monthCompras += credited;
      monthRevenue += num(p.amountReceived) ?? num(p.amount) ?? 0;
      if (num(p.compras) !== null && credited !== p.compras) monthAdjusted++;
    });
    return { monthCompras, monthRevenue, monthAdjusted, pending, boughtThisWeek, newThisWeek, low, empty, suspended, legacy };
  }

  /** Compras usadas por um cliente (mais recentes primeiro). */
  static async usage(userId: string): Promise<UsageRow[]> {
    const snap = await withTimeout(get(ref(database, `usage/${userId}`)), TIMEOUT_MS, 'compras usadas');
    const rows = Object.entries((snap.val() ?? {}) as Record<string, Record<string, any>>).map(([cartId, u]) => ({
      cartId,
      at: num(u.at) ?? num(u.clientAt) ?? 0,
      store: String(u.store ?? ''),
      unlimited: !!u.unlimited,
      unpaid: !!u.unpaid,
    }));
    return rows.sort((a, b) => b.at - a.at);
  }

  /** O que os admins fizeram a este cliente (registo de auditoria). */
  static async audit(userId: string): Promise<AuditRow[]> {
    const snap = await withTimeout(
      get(query(ref(database, 'audit_logs'), orderByChild('targetUserId'), equalTo(userId), limitToLast(50))),
      TIMEOUT_MS,
      'histórico do cliente'
    );
    const rows: AuditRow[] = [];
    snap.forEach((child) => {
      const a = child.val() ?? {};
      rows.push({
        id: child.key!,
        action: String(a.action ?? ''),
        adminEmail: String(a.adminEmail ?? ''),
        at: num(a.timestamp) ?? num(a.clientTimestamp) ?? 0,
        details: a.details ?? null,
      });
    });
    return rows.sort((a, b) => b.at - a.at);
  }

  /** Suspende a conta (a app bloqueia criar e editar e mostra o motivo). */
  static async suspend(userId: string, reason: string, adminEmail: string, adminUid: string): Promise<{ success: boolean; message?: string }> {
    const text = reason.trim().slice(0, 300);
    if (!text) return { success: false, message: 'Escreve o motivo.' };
    try {
      await withTimeout(
        update(ref(database), {
          [`users/${userId}/suspended`]: true,
          [`users/${userId}/suspendReason`]: text,
          [`users/${userId}/suspendedAt`]: serverTimestamp(),
          [`users/${userId}/updatedAt`]: serverTimestamp(),
        }),
        TIMEOUT_MS,
        'suspender'
      );
      AuditLogService.log({ action: 'user_suspend', adminEmail, adminUid, targetUserId: userId, details: { reason: text } });
      return { success: true };
    } catch (error) {
      console.error('[AdminClients] Erro ao suspender:', error);
      return { success: false, message: 'Não foi possível suspender. Confirma se tens internet e tenta outra vez.' };
    }
  }

  static async reactivate(userId: string, adminEmail: string, adminUid: string): Promise<{ success: boolean; message?: string }> {
    try {
      await withTimeout(
        update(ref(database), {
          [`users/${userId}/suspended`]: null,
          [`users/${userId}/suspendReason`]: null,
          [`users/${userId}/suspendedAt`]: null,
          [`users/${userId}/updatedAt`]: serverTimestamp(),
        }),
        TIMEOUT_MS,
        'reactivar'
      );
      AuditLogService.log({ action: 'user_reactivate', adminEmail, adminUid, targetUserId: userId, details: {} });
      return { success: true };
    } catch (error) {
      console.error('[AdminClients] Erro ao reactivar:', error);
      return { success: false, message: 'Não foi possível reactivar. Confirma se tens internet e tenta outra vez.' };
    }
  }
}

/** "agora", "há 5 min", "há 3 h", "há 2 dias", "há 3 meses". */
export function ago(at: number | null, now = Date.now()): string {
  if (!at) return 'nunca';
  const diff = Math.max(0, now - at);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(diff / DAY_MS);
  if (days < 60) return days === 1 ? 'há 1 dia' : `há ${days} dias`;
  return `há ${Math.floor(days / 30)} meses`;
}
