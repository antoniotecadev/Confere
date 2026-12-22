/**
 * Admin — gestão de pagamentos.
 *
 * - Lista em tempo real via Firebase (1.ª página) + "Carregar mais"
 * - Filtros: Pendentes / Todos / Aprovados / Rejeitados
 * - Aprovar (com confirmação) → activa o Premium
 * - Rejeitar com motivo obrigatório
 * - Comprovativo em ecrã completo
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
  Alert,
  FlatList,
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
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { formatKz } from '@/utils/price';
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
  const processApprove = async (payment: AdminPayment) => {
    setIsProcessingId(payment.id);
    const result = await AdminPaymentsService.approvePayment(
      payment,
      adminUser?.email ?? 'unknown',
      adminUser?.uid ?? 'unknown'
    );
    setIsProcessingId(null);

    if (result.success) {
      showToast('Pagamento aprovado. Premium activado.', { tone: 'success' });
    } else {
      showToast(result.message ?? 'Não foi possível aprovar.', { tone: 'danger' });
    }
  };

  const handleApprove = (payment: AdminPayment) => {
    const duration = AdminPaymentsService.formatDuration(payment.durationDays);
    // Os pagamentos novos já são validados pelas regras; os antigos podem ter preços antigos
    const warning = AdminPaymentsService.matchingPlan(payment)
      ? ''
      : '\n\nAtenção: este valor não corresponde a nenhum plano actual. Aprova só se o comprovativo confirmar este valor.';
    Alert.alert(
      'Aprovar pagamento?',
      `Utilizador: ...${payment.userId.slice(-8)}\nPlano: ${duration}\nValor: ${formatKz(payment.amount)}\n\nConfirma que o comprovativo no WhatsApp tem este ID e este valor. O Premium fica activo já.${warning}`,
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
            <Badge label={AdminPaymentsService.formatDuration(item.durationDays)} tone="primary" />
            <Money value={item.amount} size="subtitle" />
          </View>

          {item.receiptUri ? (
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
    actionBtn: { flex: 1 },

    allLoaded: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center' },
    receiptFull: { flex: 1, width: '100%' },
  });
