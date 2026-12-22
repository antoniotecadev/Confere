import { database } from '@/config/firebaseConfig';
import { DEFAULT_PLAN } from '@/constants/plans';
import { isOnline, withTimeout } from '@/services/network';
import * as SecureStore from '@/services/secure-storage';
import { get, push, ref, serverTimestamp, set, update } from 'firebase/database';
import { getExpoPushToken } from './NotificationService';
import { UserService } from './UserService';

const PREMIUM_STATUS_KEY = 'confere_premium_status';
const LAST_SYNC_KEY = 'confere_premium_last_sync';
const TRIAL_START_KEY = 'confere_trial_started_at';

/** Duração do teste grátis (acesso total) a contar da primeira abertura da app. */
export const TRIAL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const FIREBASE_TIMEOUT_MS = 8000;

/**
 * - `premium`: pagamento aprovado e dentro da validade.
 * - `trial`: dentro dos 7 dias de teste grátis.
 * - `expired`: sem Premium e com o teste terminado: pode ver tudo, mas não criar/editar carrinhos.
 */
export type AccessState = 'premium' | 'trial' | 'expired';

export interface Access {
  state: AccessState;
  /** Pode criar e editar carrinhos. */
  canEdit: boolean;
  trialEndsAt: number;
  trialDaysLeft: number;
  premiumExpiresAt: number | null;
  /** Estado do último pagamento (ex.: `pending` enquanto o comprovativo é validado). */
  paymentStatus: PremiumStatus['status'];
}

export interface PremiumStatus {
  isPremium: boolean;
  expiresAt: number | null;
  paymentMethod: 'google' | 'multicaixa' | null;
  status: 'pending' | 'approved' | 'rejected' | 'expired'  | 'inactive' | null;
  /** Motivo escrito pelo admin quando o último pagamento foi recusado. */
  rejectReason?: string | null;
  lastSync: number;
}

export interface PaymentRequest {
  userId: string;
  amount: number;
  receiptUri: string;
  deviceInfo: any;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: any;
}

class PremiumServiceClass {
  private access: Access | null = null;
  private listeners = new Set<() => void>();
  private refreshing: Promise<Access> | null = null;

  // ── Acesso (Premium + teste grátis) ──────────────────────────────────────

  /** Último acesso calculado (pode ser null antes do primeiro cálculo). */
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
  }

  /**
   * Calcula o acesso. Primeiro com os dados locais (instantâneo, funciona offline);
   * com `refresh`, confirma no Firebase com limite de tempo. Nunca mostra alertas nem bloqueia por falta de rede.
   */
  async getAccess({ refresh = true }: { refresh?: boolean } = {}): Promise<Access> {
    const trialStart = await this.getLocalTrialStart();
    const local = this.computeAccess(await this.getLocalStatus(), trialStart);
    this.setAccess(local);
    if (!refresh) return local;

    if (!this.refreshing) {
      this.refreshing = this.refreshFromServer(trialStart).finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  private async refreshFromServer(localTrialStart: number): Promise<Access> {
    let status = await this.getLocalStatus();
    let trialStart = localTrialStart;

    if (await isOnline()) {
      try {
        status = await withTimeout(this.getPremiumStatusFromFirebase(), FIREBASE_TIMEOUT_MS, 'estado Premium');
        await this.saveLocalStatus(status);
      } catch (error) {
        console.warn('[Premium] Não foi possível confirmar no servidor; a usar dados locais.', error);
      }
      try {
        trialStart = await withTimeout(this.syncTrialStart(localTrialStart), FIREBASE_TIMEOUT_MS, 'teste grátis');
      } catch (error) {
        console.warn('[Premium] Não foi possível sincronizar o teste grátis.', error);
      }
    }

    const access = this.computeAccess(status, trialStart);
    this.setAccess(access);
    return access;
  }

  private computeAccess(status: PremiumStatus | null, trialStart: number): Access {
    const now = Date.now();
    const trialEndsAt = trialStart + TRIAL_DAYS * DAY_MS;
    const trialDaysLeft = Math.max(0, Math.ceil((trialEndsAt - now) / DAY_MS));
    const premiumValid =
      status?.status === 'approved' && status.isPremium && (!status.expiresAt || status.expiresAt > now);

    const state: AccessState = premiumValid ? 'premium' : now < trialEndsAt ? 'trial' : 'expired';
    return {
      state,
      canEdit: state !== 'expired',
      trialEndsAt,
      trialDaysLeft,
      premiumExpiresAt: status?.expiresAt ?? null,
      paymentStatus: status?.status ?? null,
    };
  }

  /** Data de início do teste guardada no dispositivo (criada na primeira chamada). */
  private async getLocalTrialStart(): Promise<number> {
    const stored = Number(await SecureStore.getItemAsync(TRIAL_START_KEY));
    if (stored > 0) return stored;
    const now = Date.now();
    await SecureStore.setItemAsync(TRIAL_START_KEY, String(now));
    return now;
  }

  /**
   * Junta a data local com a do servidor e fica com a mais antiga, para o teste não recomeçar
   * ao reinstalar a app. (Na web, se o browser apagar os dados, o identificador muda e o teste recomeça.)
   */
  private async syncTrialStart(localStart: number): Promise<number> {
    const userId = await UserService.getUserId();
    const trialRef = ref(database, `users/${userId}/trialStartedAt`);
    const snapshot = await get(trialRef);
    const remote = Number(snapshot.val());

    if (remote > 0 && remote < localStart) {
      await SecureStore.setItemAsync(TRIAL_START_KEY, String(remote));
      return remote;
    }
    if (!(remote > 0)) await set(trialRef, localStart);
    return localStart;
  }

  /** Compatibilidade: é Premium pago e válido? */
  async isPremium(): Promise<boolean> {
    return (await this.getAccess()).state === 'premium';
  }

  /**
   * 📱 Obtém status armazenado localmente (SecureStore)
   */
  private async getLocalStatus(): Promise<PremiumStatus | null> {
    try {
      const stored = await SecureStore.getItemAsync(PREMIUM_STATUS_KEY);
      if (!stored) return null;

      return JSON.parse(stored) as PremiumStatus;
    } catch (error) {
      console.error('Erro ao ler status local:', error);
      return null;
    }
  }

  /**
   * 💾 Salva status localmente (SecureStore)
   */
  private async saveLocalStatus(status: PremiumStatus): Promise<void> {
    try {
      await SecureStore.setItemAsync(PREMIUM_STATUS_KEY, JSON.stringify(status));
      await SecureStore.setItemAsync(LAST_SYNC_KEY, Date.now().toString());
    } catch (error) {
      console.error('Erro ao salvar status local:', error);
    }
  }

  /**
   * 🔄 Verifica Firebase e actualiza cache local
   */
  private async checkAndUpdateFromFirebase(): Promise<boolean> {
    try {
      const status = await this.getPremiumStatusFromFirebase();
      await this.saveLocalStatus(status);
      return status.isPremium;
    } catch (error) {
      console.error('Erro ao sincronizar com Firebase:', error);
      return false;
    }
  }

  /**
   * 🌐 Obtém status Premium APENAS do Firebase (usado internamente)
   */
  private async getPremiumStatusFromFirebase(): Promise<PremiumStatus> {
    try {
      const userId = await UserService.getUserId();
      const [snapshot, paymentsSnap] = await Promise.all([
        get(ref(database, `users/${userId}`)),
        get(ref(database, `payments/${userId}`)),
      ]);

      const now = Date.now();
      const data = snapshot.val() ?? {};

      // O último pagamento diz se está "em validação" ou "recusado" (a app não escreve no perfil)
      const payments = Object.values((paymentsSnap.val() ?? {}) as Record<string, any>);
      const last = payments.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0];

      let status: PremiumStatus['status'] = data.status ?? null;
      let isPremium = false;
      let rejectReason: string | null = null;

      if (data.expiresAt && data.expiresAt < now) {
        status = 'expired';
      } else if (data.status === 'approved') {
        isPremium = true;
      }

      if (!isPremium && last?.status === 'pending') {
        status = 'pending';
      } else if (!isPremium && last?.status === 'rejected' && (last.reviewedAt ?? last.createdAt ?? 0) > (data.updatedAt ?? 0)) {
        status = 'rejected';
        rejectReason = last.rejectReason ?? null;
      }

      return {
        isPremium,
        expiresAt: data.expiresAt || null,
        paymentMethod: data.paymentMethod || null,
        status,
        rejectReason,
        lastSync: now,
      };
    } catch (error) {
      console.error('Erro ao verificar status Premium no Firebase:', error);
      throw error;
    }
  }

  /**
   * 📊 Obtém status Premium completo (com informações de sincronização)
   * Usado na tela PremiumScreen
   */
  async getPremiumStatus(): Promise<PremiumStatus> {
    try {
      if (!(await isOnline())) throw new Error('Offline');
      const status = await withTimeout(this.getPremiumStatusFromFirebase(), FIREBASE_TIMEOUT_MS, 'estado Premium');
      await this.saveLocalStatus(status);
      return status;
    } catch {
      console.log('[PremiumService] Offline - usando apenas cache local');
      // Fallback para status local
      const localStatus = await this.getLocalStatus();
      return localStatus || {
        isPremium: false,
        expiresAt: null,
        paymentMethod: null,
        status: null,
        lastSync: 0,
      };
    }
  }

  /**
   * 🔄 Força sincronização com Firebase (botão manual)
   */
  async syncStatus(): Promise<PremiumStatus> {
    const status = await withTimeout(this.getPremiumStatusFromFirebase(), FIREBASE_TIMEOUT_MS, 'estado Premium');
    await this.saveLocalStatus(status);
    void this.getAccess({ refresh: false });
    return status;
  }

  /**
   * Verifica se o usuário tem pagamento pendente
   * ✅ OPTIMIZADO: Lê apenas a pasta do próprio usuário (sem query, directo!)
   */
  async hasPendingPayment(): Promise<boolean> {
    try {
      const userId = await UserService.getUserId();

      // Lê apenas os pagamentos DESTE usuário (estrutura: payments/userId/...)
      const userPaymentsRef = ref(database, `payments/${userId}`);
      const snapshot = await withTimeout(get(userPaymentsRef), FIREBASE_TIMEOUT_MS, 'pagamentos pendentes');

      if (!snapshot.exists()) {
        return false;
      }

      const payments = snapshot.val();

      // Verificar se algum está pending
      for (const paymentId in payments) {
        const payment = payments[paymentId];
        if (payment.status === 'pending') {
          return true;
        }
      }

      return false;
    } catch (error) {
      // Sem saber, não se deixa enviar outro (evita pagamentos duplicados)
      console.error('Erro ao verificar pagamentos pendentes:', error);
      throw error;
    }
  }

  /**
   * Envia comprovativo de pagamento Multicaixa
   */
  async submitPayment(receiptUri: string, amount: number = DEFAULT_PLAN.price, durationDays: number = DEFAULT_PLAN.durationDays): Promise<{ success: boolean; message?: string }> {
    const offlineMessage = 'Não foi possível enviar o pagamento. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta outra vez.';
    if (!(await isOnline())) return { success: false, message: offlineMessage };
    try {
      const userId = await UserService.getUserId();

      // Verificar se já tem pagamento pendente
      const hasPending = await this.hasPendingPayment();
      if (hasPending) {
        return {
          success: false,
          message: 'Já tens um pagamento à espera de validação. Aguarda a resposta antes de enviar outro.'
        };
      }

      const deviceInfo = await UserService.getDeviceInfo();

      // Obter o push token do dispositivo (silencioso se falhar). Vai com o pagamento:
      // a app não pode escrever no perfil (só os admins), e o admin lê-o daqui.
      const pushToken = await getExpoPushToken();

      const paymentId = push(ref(database, `payments/${userId}`)).key!;
      const payment: Record<string, unknown> = {
        amount,
        durationDays,
        receiptUri,
        deviceInfo,
        status: 'pending',
        createdAt: serverTimestamp(),
      };
      if (pushToken) payment.pushToken = pushToken;

      // Índice plano para paginação no painel admin (o RTDB só ordena nós planos).
      // Os dois ficam gravados de uma só vez: ou ambos, ou nenhum.
      const indexEntry: Record<string, unknown> = {
        userId,
        amount,
        durationDays,
        receiptUri,
        status:    'pending',
        createdAt: serverTimestamp(),
      };
      if (pushToken) indexEntry.pushToken = pushToken;

      await withTimeout(
        update(ref(database), {
          [`payments/${userId}/${paymentId}`]: payment,
          [`payments_index/${paymentId}`]: indexEntry,
        }),
        FIREBASE_TIMEOUT_MS * 2,
        'enviar pagamento'
      );

      return { success: true };
    } catch (error) {
      console.error('Erro ao enviar pagamento:', error);
      return { success: false, message: offlineMessage };
    }
  }

  /**
   * Força actualização do cache
   */
  async refreshStatus(): Promise<PremiumStatus> {
    return this.syncStatus();
  }
}

export const PremiumService = new PremiumServiceClass();
