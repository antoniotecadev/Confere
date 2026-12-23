/**
 * Admin — gestão de pagamentos.
 *
 * - Lista em tempo real via Firebase (1.ª página) + "Carregar mais"
 * - Filtros: Pendentes / Todos / Aprovados / Rejeitados
 * - Carregamentos: Aprovar (as compras pedidas), Aprovar com ajuste (outro número, a partir do
 *   valor recebido, com nota) ou Recusar com motivo; o utilizador é avisado
 * - Pagamentos antigos por período: Aprovar (com confirmação) activa o plano
 * - Foto do comprovativo (vem do servidor das notificações) em ecrã completo
 * - Aviso neste browser de cada pagamento novo
 */

import {
  AdminPayment,
  AdminPaymentsService,
  PaymentsPage,
} from '@/services/AdminPaymentsService';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Keyboard,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  EmptyState,
  ListItem,
  Money,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonList,
  TextField,
} from '@/components/ui';
import { auth } from '@/config/firebaseConfig';
import { PRICE_PER_PURCHASE, priceOf, purchasesLabel } from '@/constants/credits';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { fetchReceiptImage } from '@/services/ReceiptService';
import { disableAdminAlerts, enableAdminAlerts, getAdminAlertsState } from '@/services/WebPush';
import { formatKz, parsePrice } from '@/utils/price';
import { showToast } from '@/utils/toast';
import { ADMIN_MAX_WIDTH, copyWithToast, useAdmin } from './_layout';

type FilterTab = 'all' | 'pending' | 'approved' | 'rejected';

const STATUS_META = {
  pending: { label: 'Pendente', tone: 'warning' },
  approved: { label: 'Aprovado', tone: 'success' },
  rejected: { label: 'Rejeitado', tone: 'danger' },
} as const;

const formatDateTime = (value: number, withYear = true) =>
  new Date(value).toLocaleString('pt-AO', {
    day: '2-digit',
    month: 'short',
    ...(withYear && { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  });

// ─────────────────────────────────────────────────────────────────────────────
export default function AdminPaymentsScreen() {
  const t = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { adminUser } = useAdmin();

  const [allPayments, setAllPayments] = useState<AdminPayment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>('pending');
  const [loadError, setLoadError] = useState(false);
  // Todos os pendentes (não só os da 1.ª página): contadores e filtro "Pendentes"
  const [pendingPayments, setPendingPayments] = useState<AdminPayment[]>([]);

  // Comprovativo em ecrã completo
  const [receiptModal, setReceiptModal] = useState<string | null>(null);

  // Folha de rejeição
  const [rejectTarget, setRejectTarget] = useState<AdminPayment | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [isProcessingId, setIsProcessingId] = useState<string | null>(null); // pagamento a aprovar/rejeitar

  // Folha de aprovação dos carregamentos (exacta ou com ajuste)
  const [approveTarget, setApproveTarget] = useState<AdminPayment | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [receivedText, setReceivedText] = useState('');
  const [creditText, setCreditText] = useState('');
  const [adjustNote, setAdjustNote] = useState('');

  // Aviso de pagamentos novos neste browser
  const [alerts, setAlerts] = useState<'unavailable' | 'denied' | 'off' | 'on'>('unavailable');
  const [alertsBusy, setAlertsBusy] = useState(false);
  useEffect(() => {
    void getAdminAlertsState().then(setAlerts);
  }, []);
  const getIdToken = () => auth.currentUser?.getIdToken() ?? Promise.resolve(null);
  const toggleAlerts = async () => {
    setAlertsBusy(true);
    try {
      if (alerts === 'on') {
        await disableAdminAlerts(getIdToken);
        showToast('Avisos de pagamentos desligados neste browser.');
      } else {
        const result = await enableAdminAlerts(getIdToken);
        showToast(result.ok ? 'Vais receber um aviso a cada pagamento novo.' : (result.message ?? 'Não foi possível ligar.'), {
          tone: result.ok ? 'success' : 'danger',
        });
      }
      setAlerts(await getAdminAlertsState());
    } finally {
      setAlertsBusy(false);
    }
  };

  // Subscrição Firebase (cleanup)
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Subscrição em tempo real ────────────────────────────────────────────────
  const subscribeRealtime = useCallback(() => {
    if (unsubscribeRef.current) unsubscribeRef.current();
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    // Segurança: se passarem 10 s sem resposta, mostra o erro de ligação (cancelado ao chegarem dados)
    timeoutRef.current = setTimeout(() => {
      console.warn('[AdminPayments] Timeout ao carregar — Firebase não respondeu');
      setLoadError(true);
      setIsLoading(false);
      setIsRefreshing(false);
    }, 10_000);

    const failed = () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setLoadError(true);
      setIsLoading(false);
      setIsRefreshing(false);
    };
    const stopPending = AdminPaymentsService.subscribeToPending(setPendingPayments, failed);
    const stopPage = AdminPaymentsService.subscribeToFirstPage((page: PaymentsPage) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      // Actualiza só a 1.ª página (em tempo real); mantém os mais antigos carregados com "Carregar mais"
      setAllPayments((prev) => {
        const freshIds = new Set(page.payments.map((p) => p.id));
        const kept = prev.filter(
          (p) => !freshIds.has(p.id) && (page.cursor === null || (p.createdAt ?? 0) < page.cursor)
        );
        return [...page.payments, ...kept];
      });
      setHasMore(page.hasMore);
      setCursor(page.cursor);
      setIsLoading(false);
      setIsRefreshing(false);
    }, failed);
    unsubscribeRef.current = () => {
      stopPending();
      stopPage();
    };
  }, []);

  useEffect(() => {
    subscribeRealtime();
    return () => {
      unsubscribeRef.current?.();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [subscribeRealtime]);

  // ── Carregar página seguinte ──────────────────────────────────────────────
  const loadMore = async () => {
    if (!hasMore || isLoadingMore || cursor === null) return;
    setIsLoadingMore(true);
    try {
      const page = await AdminPaymentsService.loadNextPage(cursor);
      setAllPayments((prev) => [
        ...prev,
        // Evitar duplicados por concorrência com a subscrição em tempo real
        ...page.payments.filter((np) => !prev.some((p) => p.id === np.id)),
      ]);
      setHasMore(page.hasMore);
      if (page.cursor !== null) setCursor(page.cursor);
    } catch {
      showToast('Não foi possível carregar mais. Confirma a ligação e tenta outra vez.', { tone: 'danger' });
    } finally {
      setIsLoadingMore(false);
    }
  };

  const onRefresh = () => {
    setIsRefreshing(true);
    setLoadError(false);
    setAllPayments([]);
    setHasMore(false);
    setCursor(null);
    subscribeRealtime();
  };

  // ── Lista filtrada ──────────────────────────────────────────────────────────
  const displayed =
    activeTab === 'all'
      ? allPayments
      : activeTab === 'pending'
        ? pendingPayments
        : allPayments.filter((p) => p.status === activeTab);

  const pendingCount = pendingPayments.length;
  const approvedCount = allPayments.filter((p) => p.status === 'approved').length;
  const rejectedCount = allPayments.filter((p) => p.status === 'rejected').length;

  // ── Aprovar ─────────────────────────────────────────────────────────────────
  const processApprove = async (
    payment: AdminPayment,
    adjust?: { compras: number; amountReceived: number; note?: string }
  ) => {
    setIsProcessingId(payment.id);
    const result = await AdminPaymentsService.approvePayment(
      payment,
      adminUser?.email ?? 'unknown',
      adminUser?.uid ?? 'unknown',
      adjust
    );
    setIsProcessingId(null);

    if (result.success) {
      setApproveTarget(null);
      const credited = adjust?.compras ?? payment.compras;
      showToast(
        credited ? `Carregadas ${purchasesLabel(credited)}. O utilizador foi avisado.` : 'Pagamento aprovado. Plano activado.',
        { tone: 'success' }
      );
    } else {
      showToast(result.message ?? 'Não foi possível aprovar.', { tone: 'danger' });
    }
  };

  const openApproveSheet = (payment: AdminPayment) => {
    setApproveTarget(payment);
    setAdjusting(false);
    setReceivedText(String(payment.amount));
    setCreditText(String(payment.compras ?? ''));
    setAdjustNote('');
  };

  // Com ajuste: o número de compras segue o valor recebido (pode ser mudado à mão)
  const receivedValue = parsePrice(receivedText);
  const creditValue = Math.floor(Number(creditText.replace(/\D/g, '')));
  const adjustError = !adjusting
    ? null
    : !(receivedValue > 0)
      ? 'Escreve o valor que recebeste.'
      : !(creditValue >= 1)
        ? 'Carrega pelo menos 1 compra.'
        : null;
  const confirmAdjusted = () => {
    if (!approveTarget || adjustError) return;
    void processApprove(approveTarget, {
      compras: creditValue,
      amountReceived: receivedValue,
      note: adjustNote.trim() || undefined,
    });
  };

  const handleApprove = (payment: AdminPayment) => {
    if (payment.compras !== null) {
      openApproveSheet(payment);
      return;
    }
    const duration = AdminPaymentsService.formatDuration(payment.durationDays);
    // Os pagamentos novos já são validados pelas regras; os antigos podem ter preços antigos
    const warning = AdminPaymentsService.matchingPlan(payment)
      ? ''
      : '\n\nAtenção: este valor não corresponde a nenhum plano actual. Aprova só se o comprovativo confirmar este valor.';
    Alert.alert(
      'Aprovar pagamento?',
      `Utilizador: ...${payment.userId.slice(-8)}\nPlano antigo: ${duration}\nValor: ${formatKz(payment.amount)}\n\nConfirma que o comprovativo tem este ID e este valor. O plano fica activo já.${warning}`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Aprovar', style: 'default', onPress: () => processApprove(payment) },
      ]
    );
  };

  // ── Rejeitar ────────────────────────────────────────────────────────────────
  const openRejectSheet = (payment: AdminPayment) => {
    setRejectTarget(payment);
    setRejectReason('');
    setRejectError(null);
  };

  const processReject = async () => {
    if (!rejectTarget) return;
    if (!rejectReason.trim()) {
      setRejectError('Escreve o motivo da rejeição.');
      return;
    }

    Keyboard.dismiss();
    setIsProcessingId(rejectTarget.id);

    const result = await AdminPaymentsService.rejectPayment(
      rejectTarget,
      rejectReason.trim(),
      adminUser?.email ?? 'unknown',
      adminUser?.uid ?? 'unknown'
    );

    setIsProcessingId(null);
    setRejectTarget(null);
    setRejectReason('');

    if (result.success) {
      showToast('Pagamento rejeitado. O utilizador foi avisado.', { tone: 'success' });
    } else {
      showToast(result.message ?? 'Não foi possível rejeitar.', { tone: 'danger' });
    }
  };

  // ── Cartão de cada pagamento ────────────────────────────────────────────────
  const renderPayment = ({ item }: { item: AdminPayment }) => {
    const status = STATUS_META[item.status] ?? STATUS_META.pending;
    const isPending = item.status === 'pending';
    const busy = isProcessingId === item.id;

    return (
      <Card padding="none">
        <View style={styles.cardHeader}>
          <Badge label={status.label} tone={status.tone} />
          <Text style={styles.cardDate}>{item.createdAt ? formatDateTime(item.createdAt) : '—'}</Text>
        </View>

        <ListItem
          icon="person-outline"
          title={item.userId}
          subtitle="Toca para copiar o ID"
          trailing={<Ionicons name="copy-outline" size={20} color={t.colors.textSubtle} />}
          chevron={false}
          onPress={() => copyWithToast(item.userId, 'ID do utilizador')}
          divider
        />

        <View style={styles.body}>
          <View style={styles.planRow}>
            <Badge
              label={item.compras !== null ? purchasesLabel(item.compras) : `Plano ${AdminPaymentsService.formatDuration(item.durationDays)}`}
              tone="primary"
            />
            <Money value={item.amount} size="subtitle" />
          </View>
          {item.status === 'approved' && item.creditedCompras !== undefined && item.creditedCompras !== item.compras ? (
            <Text style={styles.muted}>
              Ajustado: carregadas {purchasesLabel(item.creditedCompras)}
              {item.amountReceived !== undefined ? ` (recebido ${formatKz(item.amountReceived)})` : ''}
              {item.adjustNote ? ` · ${item.adjustNote}` : ''}
            </Text>
          ) : null}

          {item.compras !== null ? (
            <ServerReceipt paymentId={item.id} auto={isPending} onOpen={setReceiptModal} styles={styles} />
          ) : item.receiptUri ? (
            <Pressable
              onPress={() => setReceiptModal(item.receiptUri)}
              style={styles.receiptWrapper}
              accessibilityRole="button"
              accessibilityLabel="Ver comprovativo"
            >
              <Image source={{ uri: item.receiptUri }} style={styles.receiptThumb} contentFit="cover" />
              <View style={styles.receiptOverlay}>
                <Ionicons name="expand-outline" size={20} color={t.colors.textOnDark} />
                <Text style={styles.receiptOverlayText}>Ver comprovativo</Text>
              </View>
            </Pressable>
          ) : (
            <View style={styles.noReceipt}>
              <Ionicons name="logo-whatsapp" size={20} color={t.colors.textSubtle} />
              <Text style={styles.muted}>Comprovativo enviado pelo WhatsApp, com este ID</Text>
            </View>
          )}

          {item.reviewedAt ? (
            <Text style={styles.muted}>
              Revisto a {formatDateTime(item.reviewedAt, false)} por {item.reviewedBy?.split('@')[0] ?? '—'}
            </Text>
          ) : null}

          {isPending && (
            <View style={styles.actionsRow}>
              <Button
                title="Rejeitar"
                icon="close-outline"
                variant="dangerGhost"
                onPress={() => openRejectSheet(item)}
                disabled={busy}
                style={styles.actionBtn}
              />
              <Button
                title="Aprovar"
                icon="checkmark-outline"
                onPress={() => handleApprove(item)}
                loading={busy}
                style={styles.actionBtn}
              />
            </View>
          )}
        </View>
      </Card>
    );
  };

  const header = (
    <AppHeader title="Pagamentos" back backFallback="/admin">
      <SegmentedControl
        style={styles.constrained}
        accessibilityLabel="Filtrar pagamentos"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'pending', label: pendingCount > 0 ? `Pendentes (${pendingCount})` : 'Pendentes' },
          { value: 'all', label: 'Todos' },
          { value: 'approved', label: 'Aprovados' },
          { value: 'rejected', label: 'Rejeitados' },
        ]}
      />
    </AppHeader>
  );

  // ── A carregar ──────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <Screen header={header} contentStyle={styles.constrained}>
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  // ── Erro de ligação ─────────────────────────────────────────────────────────
  if (loadError) {
    return (
      <Screen header={header} contentStyle={styles.constrained}>
        <EmptyState
          icon="cloud-offline-outline"
          title="Erro de ligação"
          message="Não foi possível ligar ao Firebase. Verifica as regras de segurança e a tua ligação."
          action={{
            label: 'Tentar novamente',
            icon: 'refresh',
            onPress: () => {
              setLoadError(false);
              setIsLoading(true);
              subscribeRealtime();
            },
          }}
        />
      </Screen>
    );
  }

  // ── Ecrã principal ──────────────────────────────────────────────────────────
  return (
    <Screen header={header} scroll={false} padded={false}>
      <FlatList
        data={displayed}
        keyExtractor={(item) => `${item.userId}_${item.id}`}
        renderItem={renderPayment}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            colors={[t.colors.primary]}
            tintColor={t.colors.primary}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerStack}>
          {Platform.OS === 'web' && alerts !== 'unavailable' ? (
            <Card padding="none">
              <ListItem
                icon={alerts === 'on' ? 'notifications' : 'notifications-outline'}
                title={alerts === 'on' ? 'Avisos de pagamentos ligados' : 'Avisar-me de cada pagamento novo'}
                subtitle={
                  alerts === 'denied'
                    ? 'As notificações estão bloqueadas neste browser.'
                    : alerts === 'on'
                      ? 'Neste browser. Toca para desligar.'
                      : 'Recebes uma notificação neste browser sempre que alguém enviar um pedido.'
                }
                trailing={alertsBusy ? <ActivityIndicator color={t.colors.primary} /> : undefined}
                chevron={false}
                onPress={alerts === 'denied' || alertsBusy ? undefined : toggleAlerts}
              />
            </Card>
          ) : null}
          <Card style={styles.summary}>
            <View style={styles.summaryItem}>
              <Text style={styles.summaryNum}>
                {allPayments.length}
                {hasMore ? '+' : ''}
              </Text>
              <Text style={styles.summaryLabel}>Carregados</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: t.colors.warning }]}>{pendingCount}</Text>
              <Text style={styles.summaryLabel}>Pendentes</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: t.colors.success }]}>{approvedCount}</Text>
              <Text style={styles.summaryLabel}>Aprovados</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: t.colors.danger }]}>{rejectedCount}</Text>
              <Text style={styles.summaryLabel}>Rejeitados</Text>
            </View>
          </Card>
          </View>
        }
        ListFooterComponent={
          hasMore ? (
            <Button
              title="Carregar mais"
              icon="chevron-down-outline"
              variant="secondary"
              onPress={loadMore}
              loading={isLoadingMore}
            />
          ) : allPayments.length > 0 ? (
            <Text style={styles.allLoaded}>Todos os {allPayments.length} pagamentos carregados</Text>
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState
            icon="receipt-outline"
            title="Sem pagamentos"
            message={
              activeTab === 'pending' ? 'Não há pagamentos à espera de revisão.' : 'Não há registos neste filtro.'
            }
          />
        }
      />

      {/* Comprovativo em ecrã completo */}
      <Modal
        visible={!!receiptModal}
        animationType="fade"
        onRequestClose={() => setReceiptModal(null)}
      >
        <Screen
          scroll={false}
          padded={false}
          header={<AppHeader title="Comprovativo" back={() => setReceiptModal(null)} />}
        >
          {receiptModal && (
            <Image
              source={{ uri: receiptModal }}
              style={styles.receiptFull}
              contentFit="contain"
              accessibilityLabel="Comprovativo de pagamento"
            />
          )}
        </Screen>
      </Modal>

      {/* Aprovar um carregamento (exacto ou com ajuste) */}
      <Sheet
        visible={!!approveTarget}
        onClose={() => setApproveTarget(null)}
        title={adjusting ? 'Aprovar com ajuste' : 'Aprovar carregamento'}
        subtitle={
          approveTarget
            ? `Pedido: ${purchasesLabel(approveTarget.compras ?? 0)} (${formatKz(approveTarget.amount)}) · ...${approveTarget.userId.slice(-8)}`
            : undefined
        }
        footer={
          approveTarget ? (
            adjusting ? (
              <>
                <Button
                  title={adjustError ? 'Aprovar com ajuste' : `Carregar ${purchasesLabel(creditValue)}`}
                  icon="checkmark-outline"
                  onPress={confirmAdjusted}
                  disabled={!!adjustError}
                  loading={isProcessingId === approveTarget.id}
                />
                <Button title="Voltar" variant="ghost" onPress={() => setAdjusting(false)} />
              </>
            ) : (
              <>
                <Button
                  title={`Aprovar ${purchasesLabel(approveTarget.compras ?? 0)}`}
                  icon="checkmark-outline"
                  onPress={() => void processApprove(approveTarget)}
                  loading={isProcessingId === approveTarget.id}
                />
                <Button title="Aprovar com ajuste" icon="create-outline" variant="secondary" onPress={() => setAdjusting(true)} />
                <Button
                  title="Recusar"
                  icon="close-outline"
                  variant="dangerGhost"
                  onPress={() => {
                    const target = approveTarget;
                    setApproveTarget(null);
                    openRejectSheet(target);
                  }}
                />
              </>
            )
          ) : null
        }
      >
        {approveTarget && !adjusting ? (
          <Text style={styles.muted}>
            Confirma na foto do comprovativo que recebeste {formatKz(approveTarget.amount)}. As compras entram já no saldo do
            utilizador e ele recebe um aviso.
          </Text>
        ) : null}
        {approveTarget && adjusting ? (
          <View style={styles.sheetBody}>
            <TextField
              label="Valor recebido"
              variant="money"
              value={receivedText}
              onChangeText={(value) => {
                setReceivedText(value);
                const compras = AdminPaymentsService.comprasFor(parsePrice(value));
                setCreditText(compras > 0 ? String(compras) : '');
              }}
              helper={`${formatKz(PRICE_PER_PURCHASE)} por compra.`}
              autoFocus
            />
            <TextField
              label="Compras a carregar"
              keyboardType="number-pad"
              inputMode="numeric"
              value={creditText}
              onChangeText={(value) => setCreditText(value.replace(/\D/g, '').slice(0, 4))}
              helper={
                creditValue >= 1 && receivedValue > 0 && priceOf(creditValue) !== receivedValue
                  ? `Atenção: ${purchasesLabel(creditValue)} valem ${formatKz(priceOf(creditValue))}.`
                  : 'Qualquer número a partir de 1.'
              }
              error={adjustError}
            />
            <TextField
              label="Nota para o utilizador (opcional)"
              placeholder="Ex.: o valor transferido foi menor."
              value={adjustNote}
              onChangeText={setAdjustNote}
              maxLength={200}
            />
            {!adjustError && approveTarget.compras !== null ? (
              <Text style={styles.muted}>
                O utilizador vai ver: «Carregámos {purchasesLabel(creditValue)}. Pediste {approveTarget.compras}, mas o pagamento
                recebido foi de {formatKz(receivedValue)}.{adjustNote.trim() ? ` ${adjustNote.trim()}` : ''}»
              </Text>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      {/* Rejeitar com motivo */}
      <Sheet
        visible={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title="Rejeitar pagamento"
        subtitle={rejectTarget ? `Utilizador: ...${rejectTarget.userId.slice(-8)}` : undefined}
        footer={
          <>
            <Button
              title="Confirmar rejeição"
              icon="close-circle-outline"
              variant="danger"
              onPress={processReject}
              disabled={!rejectReason.trim()}
              loading={isProcessingId !== null && isProcessingId === rejectTarget?.id}
            />
            <Button title="Cancelar" variant="ghost" onPress={() => setRejectTarget(null)} />
          </>
        }
      >
        <TextField
          label="Motivo da rejeição"
          placeholder="Ex.: comprovativo ilegível, valor incorrecto..."
          value={rejectReason}
          onChangeText={(value) => {
            setRejectReason(value);
            setRejectError(null);
          }}
          error={rejectError}
          helper="O utilizador vai ver este motivo."
          multiline
          numberOfLines={3}
          textAlignVertical="top"
          autoFocus
        />
      </Sheet>
    </Screen>
  );
}

/** Foto do comprovativo guardada no servidor das notificações (carregamentos novos). */
function ServerReceipt({
  paymentId,
  auto,
  onOpen,
  styles,
}: {
  paymentId: string;
  /** Carrega logo (pendentes); nos outros, só quando se toca. */
  auto: boolean;
  onOpen: (uri: string) => void;
  styles: ReturnType<typeof makeStyles>;
}) {
  const t = useTheme();
  const [state, setState] = useState<'idle' | 'loading' | 'none' | 'error' | { uri: string }>(auto ? 'loading' : 'idle');

  const fetchPhoto = useCallback(async (): Promise<'none' | 'error' | { uri: string }> => {
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('sem sessão');
      const uri = await fetchReceiptImage(token, paymentId);
      return uri ? { uri } : 'none';
    } catch (error) {
      console.warn('[AdminPayments] Foto do comprovativo:', error);
      return 'error';
    }
  }, [paymentId]);

  const load = () => {
    setState('loading');
    void fetchPhoto().then(setState);
  };

  useEffect(() => {
    if (!auto) return;
    let alive = true;
    void fetchPhoto().then((result) => alive && setState(result));
    return () => {
      alive = false;
    };
  }, [auto, fetchPhoto]);

  if (typeof state === 'object') {
    return (
      <Pressable
        onPress={() => onOpen(state.uri)}
        style={styles.receiptWrapper}
        accessibilityRole="button"
        accessibilityLabel="Ver comprovativo"
      >
        <Image source={{ uri: state.uri }} style={styles.receiptThumb} contentFit="cover" />
        <View style={styles.receiptOverlay}>
          <Ionicons name="expand-outline" size={20} color={t.colors.textOnDark} />
          <Text style={styles.receiptOverlayText}>Ver comprovativo</Text>
        </View>
      </Pressable>
    );
  }
  if (state === 'loading') {
    return (
      <View style={styles.noReceipt}>
        <ActivityIndicator color={t.colors.primary} />
      </View>
    );
  }
  if (state === 'none') {
    return (
      <View style={styles.noReceipt}>
        <Ionicons name="logo-whatsapp" size={20} color={t.colors.textSubtle} />
        <Text style={styles.muted}>Sem foto no servidor: pode ter vindo pelo WhatsApp, com este ID</Text>
      </View>
    );
  }
  return (
    <Pressable onPress={load} style={styles.noReceipt} accessibilityRole="button">
      <Ionicons name={state === 'error' ? 'refresh' : 'image-outline'} size={20} color={t.colors.primary} />
      <Text style={styles.muted}>{state === 'error' ? 'Não foi possível abrir a foto. Tocar para tentar de novo' : 'Ver a foto do comprovativo'}</Text>
    </Pressable>
  );
}

// ─── Estilos ──────────────────────────────────────────────────────────────────
const makeStyles = (t: Theme) =>
  StyleSheet.create({
    constrained: { width: '100%', maxWidth: ADMIN_MAX_WIDTH, alignSelf: 'center' },
    listContent: {
      width: '100%',
      maxWidth: ADMIN_MAX_WIDTH,
      alignSelf: 'center',
      padding: t.space.md,
      gap: t.space.md,
    },

    summary: { flexDirection: 'row', gap: 0, paddingHorizontal: t.space.xs },
    summaryItem: { flex: 1, alignItems: 'center', gap: 2 },
    summaryNum: { ...t.type.subtitle, color: t.colors.text, fontVariant: ['tabular-nums'] },
    summaryLabel: { ...t.type.caption, color: t.colors.textMuted },

    cardHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: t.space.sm,
      paddingHorizontal: t.space.md,
      paddingTop: t.space.md,
      paddingBottom: t.space.xs,
    },
    cardDate: { ...t.type.caption, color: t.colors.textSubtle },
    body: { padding: t.space.md, gap: t.space.sm },
    planRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: t.space.sm },
    muted: { ...t.type.footnote, color: t.colors.textMuted },

    receiptWrapper: { borderRadius: t.radius.md, overflow: 'hidden', backgroundColor: t.colors.surfaceMuted },
    receiptThumb: { width: '100%', height: 180 },
    receiptOverlay: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      minHeight: t.size.touch,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: t.space.xs,
      backgroundColor: t.colors.overlay,
    },
    receiptOverlayText: { ...t.type.footnote, fontWeight: '600', color: t.colors.textOnDark },
    noReceipt: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: t.space.xs,
      minHeight: 64,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surfaceMuted,
    },

    actionsRow: { flexDirection: 'row', gap: t.space.sm, marginTop: t.space.xxs },
    headerStack: { gap: t.space.md },
    sheetBody: { gap: t.space.md },
    actionBtn: { flex: 1 },

    allLoaded: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center' },
    receiptFull: { flex: 1, width: '100%' },
  });
