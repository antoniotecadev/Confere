/**
 * 👥 Admin Users Service
 *
 * Gestão manual de utilizadores pelo painel de admin:
 * - Pesquisar por ID
 * - Ver o saldo de compras, o antigo plano por período e o histórico de pagamentos
 * - Ajustar o saldo à mão (com motivo)
 * - Transferir o saldo (e o plano) para outro telefone
 * - Activar / desactivar / estender o antigo plano por período
 */

import { database } from '@/config/firebaseConfig';
import { withTimeout } from '@/services/network';
import { FREE_PURCHASES } from '@/constants/credits';
import { get, increment, ref, serverTimestamp, update } from 'firebase/database';
import { toClient, type ClientRow } from './AdminClientsService';
import { AuditLogService } from './AuditLogService';

/** Sem rede, o Firebase espera para sempre: ao fim disto desiste e avisa. */
const TIMEOUT_MS = 15_000;

export interface AdminUserData {
  userId: string;
  isPremium: boolean;
  status: 'pending' | 'approved' | 'rejected' | 'inactive' | null;
  expiresAt: number | null;
  paymentMethod: string | null;
  updatedAt: number | null;
  /** Saldo de compras; null = ainda não abriu a app com internet (vai começar com as grátis). */
  remaining: number | null;
  /** Carregadas, pago, visto, suspensão (o mesmo que a lista de clientes). */
  client: ClientRow;
}

export interface AdminUserPayment {
  id: string;
  amount: number;
  /** Carregamentos: compras pedidas e carregadas. */
  compras?: number;
  creditedCompras?: number;
  /** Pagamentos antigos por período. */
  durationDays?: number;
  receiptUri?: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  createdAt: number;
  reviewedAt?: number;
  reviewedBy?: string;
  rejectReason?: string;
  deviceInfo: any;
}

// ─────────────────────────────────────────────────────────────────────────────
export class AdminUsersService {

  /**
   * Busca dados de um utilizador pelo ID.
   * Retorna null se não existir; falha de rede ou de permissão lança erro (não é "não existe").
   */
  static async getUserById(userId: string): Promise<AdminUserData | null> {
    const userRef = ref(database, `users/${userId}`);
    const snap = await withTimeout(get(userRef), TIMEOUT_MS, 'procurar utilizador');

    if (!snap.exists()) return null;

    const data = snap.val();
    return {
      userId,
      isPremium:     !!data.isPremium,
      status:        data.status ?? null,
      expiresAt:     data.expiresAt ?? null,
      paymentMethod: data.paymentMethod ?? null,
      updatedAt:     data.updatedAt ?? null,
      remaining:     typeof data.remaining === 'number' ? data.remaining : null,
      client:        toClient(userId, data),
    };
  }

  /**
   * Busca todos os pagamentos de um utilizador específico.
   */
  static async getUserPayments(userId: string): Promise<AdminUserPayment[]> {
    const paymentsRef = ref(database, `payments/${userId}`);
    const snap = await withTimeout(get(paymentsRef), TIMEOUT_MS, 'procurar pagamentos');

    if (!snap.exists()) return [];

    const data = snap.val() as Record<string, Omit<AdminUserPayment, 'id'>>;
    const list: AdminUserPayment[] = Object.entries(data).map(([id, p]) => ({
      id,
      ...p,
    }));

    // Ordenar por data decrescente
    return list.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  }

  /**
   * Activa ou estende Premium manualmente.
   * Se já tiver Premium activo, estende a partir da data de expiração.
   */
  static async activatePremium(
    userId: string,
    durationDays: number,
    adminEmail: string,
    adminUid: string
  ): Promise<{ success: boolean; message?: string }> {
    try {
      const userRef = ref(database, `users/${userId}`);
      const snap    = await withTimeout(get(userRef), TIMEOUT_MS, 'ler utilizador');

      const now          = Date.now();
      const currentExpiry: number = snap.exists() ? (snap.val().expiresAt ?? 0) : 0;
      const base         = currentExpiry > now ? currentExpiry : now;
      const expiresAt    = base + durationDays * 24 * 60 * 60 * 1000;

      await withTimeout(update(userRef, {
        isPremium:     true,
        status:        'approved',
        expiresAt,
        paymentMethod: 'admin',
        updatedAt:     serverTimestamp(),
      }), TIMEOUT_MS, 'activar Premium');

      AuditLogService.log({
        action:       'premium_activate',
        adminEmail,
        adminUid,
        targetUserId: userId,
        details: { durationDays, expiresAt, source: 'manual' },
      });

      return { success: true };
    } catch (error) {
      console.error('[AdminUsers] Erro ao activar Premium:', error);
      return { success: false, message: 'Não foi possível activar o Premium.' };
    }
  }

  /**
   * Desactiva Premium imediatamente.
   */
  static async deactivatePremium(
    userId: string,
    adminEmail: string,
    adminUid: string
  ): Promise<{ success: boolean; message?: string }> {
    try {
      const userRef = ref(database, `users/${userId}`);
      await withTimeout(update(userRef, {
        isPremium:  false,
        status:     'inactive',
        expiresAt:  null,
        updatedAt:  serverTimestamp(),
      }), TIMEOUT_MS, 'desactivar Premium');

      AuditLogService.log({
        action:       'premium_deactivate',
        adminEmail,
        adminUid,
        targetUserId: userId,
        details: { source: 'manual' },
      });

      return { success: true };
    } catch (error) {
      console.error('[AdminUsers] Erro ao desactivar Premium:', error);
      return { success: false, message: 'Não foi possível desactivar o Premium.' };
    }
  }

  /** Um ID da app: sem os caracteres que o Firebase não aceita numa chave. */
  static isValidUserId(id: string): boolean {
    return /^[^.#$[\]/\s\u0000-\u001f\u007f]{1,128}$/.test(id);
  }

  /**
   * Soma (ou tira, com `delta` negativo) compras ao saldo, com motivo no registo de auditoria.
   * Usa `increment`: se o telemóvel gastar uma compra ao mesmo tempo, nenhuma escrita apaga a outra.
   */
  static async adjustCredits(
    userId: string,
    delta: number,
    reason: string,
    adminEmail: string,
    adminUid: string
  ): Promise<{ success: boolean; message?: string; remaining?: number }> {
    if (!Number.isInteger(delta) || delta === 0) return { success: false, message: 'Escreve um número diferente de 0.' };
    try {
      const snap = await withTimeout(get(ref(database, `users/${userId}/remaining`)), TIMEOUT_MS, 'ler saldo');
      const current: number | null = typeof snap.val() === 'number' ? snap.val() : null;
      const before = current ?? FREE_PURCHASES;
      if (before + delta < 0) return { success: false, message: `O saldo é ${before}: não dá para tirar ${-delta}.` };
      await withTimeout(
        update(ref(database), {
          [`users/${userId}/remaining`]: current === null ? before + delta : increment(delta),
          [`users/${userId}/updatedAt`]: serverTimestamp(),
        }),
        TIMEOUT_MS,
        'ajustar saldo'
      );
      AuditLogService.log({
        action: 'credits_adjust',
        adminEmail,
        adminUid,
        targetUserId: userId,
        details: { delta, before, after: before + delta, reason: reason.slice(0, 200) },
      });
      return { success: true, remaining: before + delta };
    } catch (error) {
      console.error('[AdminUsers] Erro ao ajustar o saldo:', error);
      return { success: false, message: 'Não foi possível ajustar o saldo. Confirma se tens internet e tenta outra vez.' };
    }
  }

  /**
   * Passa o saldo de compras (e o antigo plano, se ainda estiver activo) de um telefone para
   * outro: o cliente mudou de telefone, limpou os dados, ou no iPhone carregou no Safari e
   * instalou a app depois. O antigo fica com 0. Tudo numa só escrita: ou tudo, ou nada.
   */
  static async transferPremium(
    fromId: string,
    toId: string,
    adminEmail: string,
    adminUid: string
  ): Promise<{ success: boolean; message?: string; expiresAt?: number; moved?: number }> {
    if (!this.isValidUserId(toId)) return { success: false, message: 'O ID novo não é válido.' };
    if (fromId === toId) return { success: false, message: 'O ID novo é igual ao actual.' };
    try {
      const [fromSnap, toSnap] = await Promise.all([
        withTimeout(get(ref(database, `users/${fromId}`)), TIMEOUT_MS, 'ler utilizador'),
        withTimeout(get(ref(database, `users/${toId}`)), TIMEOUT_MS, 'ler utilizador novo'),
      ]);
      const from = fromSnap.val() ?? {};
      const to = toSnap.val() ?? {};
      const now = Date.now();
      const planActive = !!(from.isPremium && from.status === 'approved' && (from.expiresAt ?? 0) > now);
      const moved: number = typeof from.remaining === 'number' ? from.remaining : 0;
      if (!planActive && moved <= 0) {
        return { success: false, message: 'Este utilizador não tem compras nem plano activo para transferir.' };
      }

      const changes: Record<string, unknown> = {
        [`users/${toId}/transferredFrom`]: fromId,
        [`users/${toId}/updatedAt`]: serverTimestamp(),
        [`users/${fromId}/transferredTo`]: toId,
        [`users/${fromId}/updatedAt`]: serverTimestamp(),
      };
      if (moved > 0) {
        // O telefone novo ainda sem saldo fica com o do antigo (as grátis não se somam outra vez)
        changes[`users/${toId}/remaining`] = typeof to.remaining === 'number' ? increment(moved) : moved;
        changes[`users/${fromId}/remaining`] = 0;
      }
      let expiresAt: number | undefined;
      if (planActive) {
        const toExpiry = to.isPremium && to.status === 'approved' ? (to.expiresAt ?? 0) : 0;
        expiresAt = Math.max(from.expiresAt, toExpiry);
        Object.assign(changes, {
          [`users/${toId}/isPremium`]: true,
          [`users/${toId}/status`]: 'approved',
          [`users/${toId}/expiresAt`]: expiresAt,
          [`users/${toId}/paymentMethod`]: 'transfer',
          [`users/${fromId}/isPremium`]: false,
          [`users/${fromId}/status`]: 'inactive',
          [`users/${fromId}/expiresAt`]: null,
        });
      } else if (!to.status) {
        changes[`users/${toId}/status`] = 'credits';
      }

      await withTimeout(update(ref(database), changes), TIMEOUT_MS, 'transferir');

      AuditLogService.log({
        action: 'premium_transfer',
        adminEmail,
        adminUid,
        targetUserId: fromId,
        details: { from: fromId, to: toId, moved, ...(expiresAt ? { expiresAt } : null) },
      });
      return { success: true, expiresAt, moved };
    } catch (error) {
      console.error('[AdminUsers] Erro ao transferir:', error);
      return {
        success: false,
        message: 'Não foi possível transferir. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta outra vez.',
      };
    }
  }

  /** Label legível para duração. */
  static formatDuration(days: number): string {
    if (days >= 365) return '1 Ano';
    if (days >= 180) return '6 Meses';
    if (days >= 90)  return '3 Meses';
    return '30 Dias';
  }

  /** Formata data de expiração. */
  static formatExpiry(expiresAt: number | null): string {
    if (!expiresAt) return '—';
    const d = new Date(expiresAt);
    return d.toLocaleString('pt-AO', {
      day: '2-digit', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  }

  /** Calcula dias restantes. Negativo = expirado. */
  static daysRemaining(expiresAt: number | null): number {
    if (!expiresAt) return -1;
    return Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000));
  }
}
