/**
 * 💳 AdminPaymentsService
 *
 * Operações do painel admin sobre pagamentos:
 * - Paginação cursor-based em payments_index (Firebase RTDB)
 * - Aprovar → activa Premium + actualiza ambos os nós + audit log
 * - Rejeitar → actualiza ambos os nós + audit log
 * - Subscrição em tempo real apenas para a 1.ª página
 */

import { auth, database } from '@/config/firebaseConfig';
import { AuditLogService } from '@/services/AuditLogService';
import { sendPushNotification } from '@/services/NotificationService';
import { notifyUserViaServer } from '@/services/WebPush';
import { ROUTES } from '@/utils/routes';
import { PLANS } from '@/constants/plans';
import { withTimeout } from '@/services/network';
import {
  endBefore,
  equalTo,
  get,
  limitToLast,
  onValue,
  orderByChild,
  query,
  ref,
  serverTimestamp,
  update,
} from 'firebase/database';

// Número de pagamentos carregados por página
const PAGE_SIZE = 20;
/** Sem rede, o Firebase espera para sempre: ao fim disto desiste e avisa. */
const TIMEOUT_MS = 15_000;
/**
 * Avisa o utilizador do resultado do pagamento. Pelo servidor de notificações (workers/push), chega
 * à versão web e à app nativa; se o servidor não existir ou falhar, vai directo à Expo (só app nativa).
 * Silencioso: o pagamento já está gravado, um aviso que falhe não é um erro.
 */
async function notifyUser(userId: string, title: string, body: string, expoToken?: string): Promise<void> {
  try {
    const idToken = await auth.currentUser?.getIdToken().catch(() => null);
    if (idToken && (await notifyUserViaServer(idToken, { userId, title, body, url: ROUTES.premium, expoToken }))) return;
    if (expoToken) await sendPushNotification(expoToken, title, body, { screen: 'Premium' });
  } catch (error) {
    console.warn('[AdminPayments] Aviso ao utilizador falhou:', error);
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** { a: 1 } com prefixo "x/y" → { "x/y/a": 1 }, para gravar vários sítios de uma só vez. */
function prefixed(path: string, values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [`${path}/${key}`, value]));
}

function failureMessage(error: unknown, verb: string): string {
  const text = String((error as Error)?.message ?? error).toLowerCase();
  if (text.includes('tempo esgotado')) return `Sem resposta do servidor. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta ${verb} outra vez.`;
  if (text.includes('permission')) return `Sem permissão para ${verb}. Confirma que a tua conta está na lista de administradores.`;
  return `Não foi possível ${verb}. Tenta outra vez.`;
}

function toPayment(id: string, p: any): AdminPayment {
  return {
    id,
    userId:       p.userId       ?? '',
    amount:       p.amount       ?? 0,
    durationDays: p.durationDays ?? 30,
    receiptUri:   p.receiptUri   ?? '',
    status:       p.status       ?? 'pending',
    createdAt:    p.createdAt    ?? 0,
    reviewedAt:   p.reviewedAt,
    reviewedBy:   p.reviewedBy,
    rejectReason: p.rejectReason,
    deviceInfo:   p.deviceInfo,
  };
}

// ─── Tipos públicos ───────────────────────────────────────────────────────────
export interface AdminPayment {
  /** paymentId gerado pelo Firebase push() */
  id: string;
  /** userId do utilizador que enviou */
  userId: string;
  amount: number;
  durationDays: number;
  receiptUri: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  reviewedAt?: number;
  reviewedBy?: string;
  rejectReason?: string;
  deviceInfo?: any;
}

export interface ApproveResult {
  success: boolean;
  message?: string;
}

export interface PaymentsPage {
  payments:  AdminPayment[];
  hasMore:   boolean;
  /** createdAt (timestamp) do registo mais antigo na página — usado como cursor para a próxima */
  cursor:    number | null;
}

// ─── Serviço ──────────────────────────────────────────────────────────────────
class AdminPaymentsServiceClass {

  // ─── Paginação (payments_index) ─────────────────────────────────────────────

  /**
   * Subscreve a 1.ª página em tempo real via payments_index.
   * Sempre que novos pagamentos chegam, o callback é invocado com os últimos PAGE_SIZE.
   * Devolve a função de cancelamento.
   */
  subscribeToFirstPage(callback: (page: PaymentsPage) => void, onError?: (error: Error) => void): () => void {
    const indexRef = ref(database, 'payments_index');
    const q = query(indexRef, orderByChild('createdAt'), limitToLast(PAGE_SIZE + 1));

    const unsubscribe = onValue(
      q,
      (snapshot) => {
        if (!snapshot.exists()) {
          callback({ payments: [], hasMore: false, cursor: null });
          return;
        }

        const result: AdminPayment[] = [];
        snapshot.forEach((child) => {
          const p = child.val();
          result.push({
            id:           child.key!,
            userId:       p.userId       ?? '',
            amount:       p.amount       ?? 0,
            durationDays: p.durationDays ?? 30,
            receiptUri:   p.receiptUri   ?? '',
            status:       p.status       ?? 'pending',
            createdAt:    p.createdAt    ?? 0,
            reviewedAt:   p.reviewedAt,
            reviewedBy:   p.reviewedBy,
            rejectReason: p.rejectReason,
            deviceInfo:   p.deviceInfo,
          });
        });

        // Mais recente primeiro
        result.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

        const hasMore   = result.length > PAGE_SIZE;
        const payments  = hasMore ? result.slice(0, PAGE_SIZE) : result;
        const cursor    = payments.length > 0 ? payments[payments.length - 1].createdAt : null;

        callback({ payments, hasMore, cursor });
      },
      (error) => {
        console.error('[AdminPayments] Firebase onValue error:', error);
        if (onError) onError(error);
        else callback({ payments: [], hasMore: false, cursor: null });
      }
    );

    return unsubscribe;
  }

  /**
   * Carrega a próxima página (one-shot) a partir do cursor.
   * cursor = createdAt do registo mais antigo da página anterior.
   */
  async loadNextPage(cursor: number): Promise<PaymentsPage> {
    try {
      const indexRef = ref(database, 'payments_index');
      const q = query(
        indexRef,
        orderByChild('createdAt'),
        endBefore(cursor),
        limitToLast(PAGE_SIZE + 1)
      );

      const snapshot = await withTimeout(get(q), TIMEOUT_MS, 'carregar mais');
      if (!snapshot.exists()) return { payments: [], hasMore: false, cursor: null };

      const result: AdminPayment[] = [];
      snapshot.forEach((child) => {
        const p = child.val();
        result.push({
          id:           child.key!,
          userId:       p.userId       ?? '',
          amount:       p.amount       ?? 0,
          durationDays: p.durationDays ?? 30,
          receiptUri:   p.receiptUri   ?? '',
          status:       p.status       ?? 'pending',
          createdAt:    p.createdAt    ?? 0,
          reviewedAt:   p.reviewedAt,
          reviewedBy:   p.reviewedBy,
          rejectReason: p.rejectReason,
          deviceInfo:   p.deviceInfo,
        });
      });

      result.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

      const hasMore  = result.length > PAGE_SIZE;
      const payments = hasMore ? result.slice(0, PAGE_SIZE) : result;
      const newCursor = payments.length > 0 ? payments[payments.length - 1].createdAt : null;

      return { payments, hasMore, cursor: newCursor };
    } catch (err) {
      console.error('[AdminPayments] Erro ao carregar mais:', err);
      throw err;
    }
  }

  /**
   * Mantido para compatibilidade com o dashboard (subscription global).
   * Usa payments_index em vez de payments/ (mais leve).
   */
  subscribeToPayments(callback: (payments: AdminPayment[]) => void): () => void {
    return this.subscribeToFirstPage(({ payments }) => callback(payments));
  }

  /**
   * Subscreve TODOS os pagamentos pendentes (não só a 1.ª página), para os contadores e o
   * filtro "Pendentes". Devolve a função de cancelamento.
   */
  subscribeToPending(callback: (payments: AdminPayment[]) => void, onError?: (error: Error) => void): () => void {
    const q = query(ref(database, 'payments_index'), orderByChild('status'), equalTo('pending'));
    return onValue(
      q,
      (snapshot) => {
        const result: AdminPayment[] = [];
        snapshot.forEach((child) => {
          result.push(toPayment(child.key!, child.val()));
        });
        result.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        callback(result);
      },
      (error) => {
        console.error('[AdminPayments] Erro ao ler pendentes:', error);
        onError?.(error);
      }
    );
  }

  /**
   * Aprova um pagamento: confirma que ainda está pendente e grava tudo de uma vez
   * (pagamento, índice e Premium do utilizador). Se a gravação falhar, nada fica a meio.
   */
  async approvePayment(
    payment: AdminPayment,
    adminEmail: string,
    adminUid: string
  ): Promise<ApproveResult> {
    try {
      const { userId, id: paymentId, durationDays, amount } = payment;
      const [paymentSnap, indexSnap, userSnap] = await withTimeout(
        Promise.all([
          get(ref(database, `payments/${userId}/${paymentId}`)),
          get(ref(database, `payments_index/${paymentId}`)),
          get(ref(database, `users/${userId}`)),
        ]),
        TIMEOUT_MS,
        'ler pagamento'
      );

      // Outro admin (ou outro separador) pode já ter tratado deste pagamento
      const current = paymentSnap.val();
      if (!current) return { success: false, message: 'Este pagamento já não existe.' };
      if (current.status !== 'pending') {
        return { success: false, message: `Este pagamento já foi ${current.status === 'approved' ? 'aprovado' : 'recusado'}.` };
      }

      const now = Date.now();
      const user = userSnap.val();
      const currentExpiry: number = user?.expiresAt ?? 0;
      // Se já tem Premium válido, estende a partir da expiração actual
      const baseTime = currentExpiry > now ? currentExpiry : now;
      const newExpiresAt = baseTime + durationDays * DAY_MS;
      const expiryLabel = new Date(newExpiresAt).toLocaleDateString('pt-AO');

      const review = { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: adminEmail };
      const changes: Record<string, unknown> = {
        ...prefixed(`payments/${userId}/${paymentId}`, review),
        ...prefixed(`users/${userId}`, {
          isPremium: true,
          status: 'approved',
          expiresAt: newExpiresAt,
          paymentMethod: 'multicaixa',
          updatedAt: serverTimestamp(),
        }),
      };
      // Pagamentos antigos podem não ter entrada no índice: não se cria uma incompleta
      if (indexSnap.exists()) Object.assign(changes, prefixed(`payments_index/${paymentId}`, review));

      await withTimeout(update(ref(database), changes), TIMEOUT_MS, 'aprovar pagamento');

      await AuditLogService.log({
        action:       'payment_approve',
        adminEmail,
        adminUid,
        targetUserId: userId,
        details: {
          paymentId,
          amount,
          durationDays,
          newExpiresAt,
          expiryLabel,
          extended: currentExpiry > now,
        },
      });

      // Notificar o utilizador (token do perfil, ou o que veio com o pagamento)
      const duration = this.formatDuration(durationDays);
      await notifyUser(
        userId,
        'Premium activado',
        `O teu pagamento de ${amount.toLocaleString('pt-AO')} Kz foi aprovado. O teu plano de ${duration} está activo até ${expiryLabel}.`,
        user?.pushToken ?? current.pushToken
      );

      return { success: true };
    } catch (err) {
      console.error('[AdminPayments] Erro ao aprovar pagamento:', err);
      return { success: false, message: failureMessage(err, 'aprovar') };
    }
  }

  /**
   * Recusa um pagamento (com motivo, que o utilizador vê no ecrã Premium).
   * O estado do utilizador não muda: a app mostra "recusado" a partir do último pagamento.
   */
  async rejectPayment(
    payment: AdminPayment,
    reason: string,
    adminEmail: string,
    adminUid: string
  ): Promise<ApproveResult> {
    try {
      const { userId, id: paymentId, amount, durationDays } = payment;
      const [paymentSnap, indexSnap, userSnap] = await withTimeout(
        Promise.all([
          get(ref(database, `payments/${userId}/${paymentId}`)),
          get(ref(database, `payments_index/${paymentId}`)),
          get(ref(database, `users/${userId}`)),
        ]),
        TIMEOUT_MS,
        'ler pagamento'
      );
      const current = paymentSnap.val();
      if (!current) return { success: false, message: 'Este pagamento já não existe.' };
      if (current.status !== 'pending') {
        return { success: false, message: `Este pagamento já foi ${current.status === 'approved' ? 'aprovado' : 'recusado'}.` };
      }

      const review = {
        status:       'rejected',
        reviewedAt:   serverTimestamp(),
        reviewedBy:   adminEmail,
        rejectReason: reason || 'Sem motivo especificado',
      };
      const changes: Record<string, unknown> = prefixed(`payments/${userId}/${paymentId}`, review);
      if (indexSnap.exists()) Object.assign(changes, prefixed(`payments_index/${paymentId}`, review));
      await withTimeout(update(ref(database), changes), TIMEOUT_MS, 'recusar pagamento');

      await AuditLogService.log({
        action:       'payment_reject',
        adminEmail,
        adminUid,
        targetUserId: userId,
        details: { paymentId, amount, durationDays, reason },
      });

      await notifyUser(
        userId,
        'Pagamento recusado',
        `O teu comprovativo não foi aceite. Motivo: ${reason}. Envia um novo comprovativo válido para activar o Premium.`,
        userSnap.val()?.pushToken ?? current.pushToken
      );

      return { success: true };
    } catch (err) {
      console.error('[AdminPayments] Erro ao rejeitar pagamento:', err);
      return { success: false, message: failureMessage(err, 'recusar') };
    }
  }

  /** O valor e a duração correspondem a um plano actual? (Pagamentos antigos podem ter preços antigos.) */
  matchingPlan(payment: Pick<AdminPayment, 'amount' | 'durationDays'>) {
    return PLANS.find((plan) => plan.durationDays === payment.durationDays && plan.price === payment.amount) ?? null;
  }

  /** Conta quantos pagamentos têm status pending. */
  countPending(payments: AdminPayment[]): number {
    return payments.filter(p => p.status === 'pending').length;
  }

  /** Formata duração em texto legível. */
  formatDuration(days: number): string {
    if (days >= 365) return `${Math.round(days / 365)} Ano${days >= 730 ? 's' : ''}`;
    if (days >= 30)  return `${Math.round(days / 30)} Mes${days >= 60 ? 'es' : ''}`;
    return `${days} Dia${days !== 1 ? 's' : ''}`;
  }
}

export const AdminPaymentsService = new AdminPaymentsServiceClass();
