/**
 * Admin — auditoria.
 *
 * - Histórico das acções dos admins em tempo real (1.ª página) + "Carregar mais"
 * - Filtro por tipo de acção
 * - Cada registo mostra: acção, admin, utilizador alvo, detalhes e data
 * - Só leitura (imutável por design)
 */

import { database } from '@/config/firebaseConfig';
import { AuditAction } from '@/services/AuditLogService';
import Ionicons from '@expo/vector-icons/Ionicons';
import { endBefore, get, limitToLast, onValue, orderByChild, query, ref } from 'firebase/database';
import React, { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppHeader, Button, Card, Chip, EmptyState, Screen, SkeletonList } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { withTimeout } from '@/services/network';
import { showToast } from '@/utils/toast';
import { ADMIN_MAX_WIDTH } from './_layout';

const PAGE_SIZE = 30;

interface AuditEntry {
  id: string;
  action: AuditAction;
  adminEmail: string;
  adminUid: string;
  targetUserId?: string;
  details?: Record<string, unknown>;
  clientTimestamp: number;
}

type FilterTab = 'all' | AuditAction;
type IconName = ComponentProps<typeof Ionicons>['name'];
/** Cor só para estado: sucesso/erro; o resto fica na cor de marca ou neutro. */
export type Tone = 'primary' | 'success' | 'danger' | 'neutral';

export const ACTION_META: Record<AuditAction, { label: string; icon: IconName; tone: Tone }> = {
  admin_login: { label: 'Entrada', icon: 'log-in-outline', tone: 'primary' },
  admin_login_failed: { label: 'Entrada falhada', icon: 'alert-circle-outline', tone: 'danger' },
  admin_logout: { label: 'Saída', icon: 'log-out-outline', tone: 'neutral' },
  premium_activate: { label: 'Activar Premium', icon: 'diamond', tone: 'success' },
  premium_deactivate: { label: 'Desactivar Premium', icon: 'diamond-outline', tone: 'danger' },
  premium_plan_change: { label: 'Alterar plano', icon: 'swap-horizontal-outline', tone: 'primary' },
  premium_transfer: { label: 'Transferir compras', icon: 'phone-portrait-outline', tone: 'primary' },
  credits_adjust: { label: 'Ajustar saldo', icon: 'wallet-outline', tone: 'primary' },
  user_suspend: { label: 'Suspender conta', icon: 'ban-outline', tone: 'danger' },
  user_reactivate: { label: 'Reactivar conta', icon: 'checkmark-circle-outline', tone: 'success' },
  payment_approve: { label: 'Aprovar pagamento', icon: 'checkmark-circle', tone: 'success' },
  payment_reject: { label: 'Rejeitar pagamento', icon: 'close-circle', tone: 'danger' },
  user_view: { label: 'Ver utilizador', icon: 'eye-outline', tone: 'neutral' },
  contact_message_read: { label: 'Ler mensagem', icon: 'mail-open-outline', tone: 'neutral' },
  contact_message_respond: { label: 'Responder mensagem', icon: 'chatbubble-outline', tone: 'primary' },
};

const FILTER_TABS: FilterTab[] = [
  'all',
  'payment_approve',
  'payment_reject',
  'premium_activate',
  'premium_deactivate',
  'premium_transfer',
  'credits_adjust',
  'user_suspend',
  'user_reactivate',
  'admin_login',
  'admin_login_failed',
];

export const toneColors = (t: Theme, tone: Tone) =>
  ({
    primary: [t.colors.primarySoft, t.colors.primary],
    success: [t.colors.successSoft, t.colors.success],
    danger: [t.colors.dangerSoft, t.colors.danger],
    neutral: [t.colors.surfaceMuted, t.colors.textMuted],
  })[tone];

/** Lê um snapshot de registos, do mais recente para o mais antigo, e separa a página do "há mais". */
function toPage(entries: AuditEntry[]) {
  entries.sort((a, b) => (b.clientTimestamp ?? 0) - (a.clientTimestamp ?? 0));
  const more = entries.length > PAGE_SIZE;
  const result = more ? entries.slice(0, PAGE_SIZE) : entries;
  const cur = result.length > 0 ? result[result.length - 1].clientTimestamp : null;
  return { result, more, cur };
}

// ─────────────────────────────────────────────────────────────────────────────
export default function AdminAuditScreen() {
  const t = useTheme();
  const styles = useThemedStyles(makeStyles);

  const [allEntries, setAllEntries] = useState<AuditEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');

  const unsubscribeRef = useRef<(() => void) | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loadError, setLoadError] = useState(false);

  // ── Subscrição em tempo real (1.ª página) ─────────────────────────────────
  const subscribe = useCallback(() => {
    if (unsubscribeRef.current) unsubscribeRef.current();

    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    const failed = (error?: Error) => {
      if (error) console.error('[AdminAudit] Erro ao carregar:', error);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setLoadError(true);
      setIsLoading(false);
      setIsRefreshing(false);
    };
    // Sem resposta em 10 s (sem rede): mostra o erro em vez de carregar para sempre
    timeoutRef.current = setTimeout(() => failed(), 10_000);

    const logsRef = ref(database, 'audit_logs');
    const q = query(logsRef, orderByChild('clientTimestamp'), limitToLast(PAGE_SIZE + 1));

    unsubscribeRef.current = onValue(q, (snapshot) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      const entries: AuditEntry[] = [];
      if (snapshot.exists()) {
        snapshot.forEach((child) => {
          entries.push({ id: child.key!, ...(child.val() as Omit<AuditEntry, 'id'>) });
        });
      }
      const { result, more, cur } = toPage(entries);

      // Actualiza a 1.ª página em tempo real; mantém as páginas extra
      setAllEntries((prev) => {
        const freshIds = new Set(result.map((e) => e.id));
        const kept = prev.filter((e) => !freshIds.has(e.id) && (cur === null || (e.clientTimestamp ?? 0) < cur));
        return [...result, ...kept];
      });
      setHasMore(more);
      setCursor(cur);
      setIsLoading(false);
      setIsRefreshing(false);
    }, failed);
  }, []);

  const retry = () => {
    setLoadError(false);
    setIsLoading(true);
    subscribe();
  };

  // ── Carregar página seguinte ───────────────────────────────────────────────
  const loadMore = async () => {
    if (!hasMore || isLoadingMore || cursor === null) return;
    setIsLoadingMore(true);
    try {
      const logsRef = ref(database, 'audit_logs');
      const q = query(logsRef, orderByChild('clientTimestamp'), endBefore(cursor), limitToLast(PAGE_SIZE + 1));
      const snapshot = await withTimeout(get(q), 15_000, 'carregar mais');
      if (!snapshot.exists()) {
        setHasMore(false);
        return;
      }

      const entries: AuditEntry[] = [];
      snapshot.forEach((child) => {
        entries.push({ id: child.key!, ...(child.val() as Omit<AuditEntry, 'id'>) });
      });
      const { result, more, cur } = toPage(entries);

      setAllEntries((prev) => [...prev, ...result.filter((ne) => !prev.some((e) => e.id === ne.id))]);
      setHasMore(more);
      if (cur !== null) setCursor(cur);
    } catch (err) {
      console.error('[AdminAudit] Erro ao carregar mais:', err);
      showToast('Não foi possível carregar mais. Confirma a ligação e tenta outra vez.', { tone: 'danger' });
    } finally {
      setIsLoadingMore(false);
    }
  };

  useEffect(() => {
    subscribe();
    return () => {
      unsubscribeRef.current?.();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [subscribe]);

  const onRefresh = () => {
    setIsRefreshing(true);
    setAllEntries([]);
    setHasMore(false);
    setCursor(null);
    subscribe();
  };

  // ── Filtro ────────────────────────────────────────────────────────────────
  const displayed = activeTab === 'all' ? allEntries : allEntries.filter((e) => e.action === activeTab);

  // ── Cada registo ──────────────────────────────────────────────────────────
  const renderEntry = ({ item }: { item: AuditEntry }) => {
    const meta = ACTION_META[item.action] ?? { label: item.action, icon: 'document-outline', tone: 'neutral' };
    const [soft, strong] = toneColors(t, meta.tone);

    const date = item.clientTimestamp
      ? new Date(item.clientTimestamp).toLocaleString('pt-AO', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      : '—';

    const adminName = item.adminEmail?.split('@')[0] ?? '—';

    return (
      <Card style={styles.entry}>
        <View style={[styles.entryIcon, { backgroundColor: soft }]}>
          <Ionicons name={meta.icon} size={20} color={strong} />
        </View>

        <View style={styles.entryContent}>
          <View style={styles.entryHeader}>
            <Text style={styles.entryAction}>{meta.label}</Text>
            <Text style={styles.entryDate}>{date}</Text>
          </View>

          <Text style={styles.entryLine}>
            <Text style={styles.entryLabel}>Admin: </Text>
            {adminName}
          </Text>

          {item.targetUserId && (
            <Text style={styles.entryLine} numberOfLines={1}>
              <Text style={styles.entryLabel}>Utilizador: </Text>
              ...{item.targetUserId.slice(-12)}
            </Text>
          )}

          {item.details && Object.keys(item.details).length > 0 && (
            <View style={styles.detailsBox}>
              <Text style={styles.detailsText} numberOfLines={2}>
                {Object.entries(item.details)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join(' · ')}
              </Text>
            </View>
          )}
        </View>
      </Card>
    );
  };

  const header = (
    <AppHeader title="Auditoria" back backFallback="/admin">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.constrained}
        contentContainerStyle={styles.chips}
        accessibilityRole="tablist"
        accessibilityLabel="Filtrar por tipo de acção"
      >
        {FILTER_TABS.map((tab) => (
          <Chip
            key={tab}
            label={tab === 'all' ? `Todos (${allEntries.length})` : ACTION_META[tab].label}
            selected={activeTab === tab}
            onPress={() => setActiveTab(tab)}
          />
        ))}
      </ScrollView>
    </AppHeader>
  );

  // ── A carregar ─────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <Screen header={header} contentStyle={styles.constrained}>
        <SkeletonList rows={6} />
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
          message="Não foi possível carregar. Confirma se tens internet (dados móveis ou Wi-Fi) e se a tua conta está na lista de administradores."
          action={{ label: 'Tentar novamente', icon: 'refresh', onPress: retry }}
        />
      </Screen>
    );
  }

  return (
    <Screen header={header} scroll={false} padded={false}>
      <FlatList
        data={displayed}
        keyExtractor={(item) => item.id}
        renderItem={renderEntry}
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
          <View style={styles.summary}>
            <Ionicons name="shield-checkmark-outline" size={20} color={t.colors.primary} />
            <Text style={styles.summaryText}>
              {allEntries.length}
              {hasMore ? '+' : ''} {allEntries.length === 1 ? 'registo' : 'registos'} de auditoria
            </Text>
            <Text style={styles.summaryNote}>Só leitura · não pode ser alterado</Text>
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
          ) : allEntries.length > 0 ? (
            <Text style={styles.allLoaded}>Todos os {allEntries.length} registos carregados</Text>
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState
            icon="document-text-outline"
            title="Sem registos"
            message={activeTab === 'all' ? 'Ainda não há acções registadas.' : 'Não há registos neste filtro.'}
          />
        }
      />
    </Screen>
  );
}

// ─── Estilos ──────────────────────────────────────────────────────────────────
const makeStyles = (t: Theme) =>
  StyleSheet.create({
    constrained: { width: '100%', maxWidth: ADMIN_MAX_WIDTH, alignSelf: 'center' },
    chips: { gap: t.space.xs },
    listContent: {
      width: '100%',
      maxWidth: ADMIN_MAX_WIDTH,
      alignSelf: 'center',
      padding: t.space.md,
      gap: t.space.sm,
    },

    summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: t.space.xs },
    summaryText: { ...t.type.bodyStrong, color: t.colors.text },
    summaryNote: { ...t.type.caption, color: t.colors.textSubtle, marginLeft: 'auto' },

    entry: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm },
    entryIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    entryContent: { flex: 1, gap: 2 },
    entryHeader: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      alignItems: 'baseline',
      gap: t.space.xs,
    },
    entryAction: { ...t.type.bodyStrong, color: t.colors.text },
    entryDate: { ...t.type.caption, color: t.colors.textSubtle },
    entryLine: { ...t.type.footnote, color: t.colors.text },
    entryLabel: { color: t.colors.textMuted },
    detailsBox: {
      marginTop: t.space.xxs,
      backgroundColor: t.colors.surfaceMuted,
      borderRadius: t.radius.sm,
      padding: t.space.xs,
    },
    detailsText: { ...t.type.caption, color: t.colors.textMuted },

    allLoaded: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center' },
  });
