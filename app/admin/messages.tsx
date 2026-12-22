/**
 * Admin — mensagens do "Fala connosco".
 *
 * - Lista em tempo real via Firebase (1.ª página) + "Carregar mais"
 * - Filtros: Pendentes / Todas / Respondidas
 * - Abrir o WhatsApp com a resposta pré-preenchida (marca como respondida)
 * - Marcar como respondida à mão
 */

import {
  AdminMessage,
  AdminMessagesService,
  MessagesPage,
} from '@/services/AdminMessagesService';
import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  EmptyState,
  ListItem,
  Screen,
  SegmentedControl,
  SkeletonList,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { showToast } from '@/utils/toast';
import { ADMIN_MAX_WIDTH, copyWithToast, useAdmin } from './_layout';

type FilterTab = 'pending' | 'all' | 'responded';

const formatDateTime = (value: number, withYear = true) =>
  new Date(value).toLocaleString('pt-AO', {
    day: '2-digit',
    month: 'short',
    ...(withYear && { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
  });

// ─────────────────────────────────────────────────────────────────────────────
export default function AdminMessagesScreen() {
  const t = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { adminUser } = useAdmin();

  const [allMessages, setAllMessages] = useState<AdminMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTab>('pending');
  const [processing, setProcessing] = useState<string | null>(null); // id da mensagem em processamento

  const unsubscribeRef = useRef<(() => void) | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loadError, setLoadError] = useState(false);

  // ── Subscrição em tempo real ────────────────────────────────────────────────
  const subscribe = useCallback(() => {
    if (unsubscribeRef.current) unsubscribeRef.current();
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    const failed = () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setLoadError(true);
      setIsLoading(false);
      setIsRefreshing(false);
    };
    // Sem resposta em 10 s (sem rede): mostra o erro em vez de carregar para sempre
    timeoutRef.current = setTimeout(failed, 10_000);

    unsubscribeRef.current = AdminMessagesService.subscribeToFirstPage((page: MessagesPage) => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      // Actualiza a 1.ª página em tempo real; mantém as páginas extra
      setAllMessages((prev) => {
        const freshIds = new Set(page.messages.map((m) => m.id));
        const kept = prev.filter(
          (m) => !freshIds.has(m.id) && (page.cursor === null || (m.timestamp ?? 0) < page.cursor)
        );
        return [...page.messages, ...kept];
      });
      setHasMore(page.hasMore);
      setCursor(page.cursor);
      setIsLoading(false);
      setIsRefreshing(false);
    }, failed);
  }, []);

  const retry = () => {
    setLoadError(false);
    setIsLoading(true);
    subscribe();
  };

  // ── Carregar página seguinte ─────────────────────────────────────────
  const loadMore = async () => {
    if (!hasMore || isLoadingMore || cursor === null) return;
    setIsLoadingMore(true);
    try {
      const page = await AdminMessagesService.loadNextPage(cursor);
      setAllMessages((prev) => [...prev, ...page.messages.filter((nm) => !prev.some((m) => m.id === nm.id))]);
      setHasMore(page.hasMore);
      if (page.cursor !== null) setCursor(page.cursor);
    } catch {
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
    setAllMessages([]);
    setHasMore(false);
    setCursor(null);
    subscribe();
  };

  // ── Mensagens filtradas ────────────────────────────────────────────────────
  const displayed = activeTab === 'all' ? allMessages : allMessages.filter((m) => m.status === activeTab);

  const pendingCount = AdminMessagesService.countPending(allMessages);
  const respondedCount = allMessages.filter((m) => m.status === 'responded').length;

  // ── Abrir WhatsApp + marcar como respondida ────────────────────────────────
  const handleReply = async (msg: AdminMessage) => {
    setProcessing(msg.id);

    const opened = await AdminMessagesService.openWhatsApp(msg.whatsappNumber, msg.message, msg.subject, msg.userId);

    if (!opened) {
      showToast(`Não foi possível abrir o WhatsApp. Número: ${msg.whatsappNumber}`, {
        tone: 'danger',
        action: { label: 'Copiar', onPress: () => copyWithToast(msg.whatsappNumber, 'Número do WhatsApp') },
      });
      setProcessing(null);
      return;
    }

    // Ao abrir o WhatsApp, a mensagem fica marcada como respondida
    if (msg.status === 'pending') {
      await AdminMessagesService.markAsResponded(msg, adminUser?.email ?? 'unknown', adminUser?.uid ?? 'unknown');
    }

    setProcessing(null);
  };

  // ── Marcar como respondida (à mão) ─────────────────────────────────────────
  const handleMarkResponded = (msg: AdminMessage) => {
    Alert.alert('Marcar como respondida?', `Confirmas que a mensagem de ${msg.whatsappNumber} já foi respondida?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Confirmar',
        onPress: async () => {
          setProcessing(msg.id);
          await AdminMessagesService.markAsResponded(msg, adminUser?.email ?? 'unknown', adminUser?.uid ?? 'unknown');
          setProcessing(null);
        },
      },
    ]);
  };

  // ── Cartão de cada mensagem ─────────────────────────────────────────────────
  const renderMessage = ({ item }: { item: AdminMessage }) => {
    const isPending = item.status === 'pending';
    const isProcessingThis = processing === item.id;

    return (
      <Card padding="none">
        <View style={styles.cardHeader}>
          <Badge label={isPending ? 'Pendente' : 'Respondida'} tone={isPending ? 'warning' : 'success'} />
          <Text style={styles.cardDate}>{item.timestamp ? formatDateTime(item.timestamp) : '—'}</Text>
        </View>

        <View style={styles.subjectRow}>
          <Ionicons name="pricetag-outline" size={18} color={t.colors.primary} />
          <Text style={styles.subjectText}>{AdminMessagesService.formatSubject(item.subject)}</Text>
        </View>

        <ListItem
          icon="logo-whatsapp"
          title={item.whatsappNumber}
          subtitle="Toca para copiar o número"
          trailing={<Ionicons name="copy-outline" size={20} color={t.colors.textSubtle} />}
          chevron={false}
          onPress={() => copyWithToast(item.whatsappNumber, 'Número do WhatsApp')}
          divider
        />
        <ListItem
          icon="person-outline"
          title={item.userId}
          subtitle="Toca para copiar o ID"
          trailing={<Ionicons name="copy-outline" size={20} color={t.colors.textSubtle} />}
          chevron={false}
          onPress={() => copyWithToast(item.userId, 'ID do utilizador')}
        />

        <View style={styles.body}>
          <View style={styles.messageBox}>
            <Text style={styles.messageText} numberOfLines={4}>
              {item.message}
            </Text>
          </View>

          {item.respondedAt ? (
            <Text style={styles.muted}>
              Respondida a {formatDateTime(item.respondedAt, false)} por {item.respondedBy?.split('@')[0] ?? '—'}
            </Text>
          ) : null}

          <View style={styles.actionsRow}>
            {isPending && (
              <Button
                title="Marcar respondida"
                icon="checkmark-outline"
                variant="secondary"
                onPress={() => handleMarkResponded(item)}
                disabled={!!processing}
                style={styles.actionBtn}
              />
            )}
            <Button
              title={isPending ? 'Responder' : 'Reabrir WhatsApp'}
              icon="logo-whatsapp"
              onPress={() => handleReply(item)}
              disabled={!!processing && !isProcessingThis}
              loading={isProcessingThis}
              style={styles.actionBtn}
            />
          </View>
        </View>
      </Card>
    );
  };

  const header = (
    <AppHeader title="Mensagens" back backFallback="/admin">
      <SegmentedControl
        style={styles.constrained}
        accessibilityLabel="Filtrar mensagens"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'pending', label: pendingCount > 0 ? `Pendentes (${pendingCount})` : 'Pendentes' },
          { value: 'all', label: 'Todas' },
          { value: 'responded', label: 'Respondidas' },
        ]}
      />
    </AppHeader>
  );

  // ── A carregar ─────────────────────────────────────────────────────────────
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
          message="Não foi possível carregar. Confirma se tens internet (dados móveis ou Wi-Fi) e se a tua conta está na lista de administradores."
          action={{ label: 'Tentar novamente', icon: 'refresh', onPress: retry }}
        />
      </Screen>
    );
  }

  // ── Ecrã principal ────────────────────────────────────────────────────────
  return (
    <Screen header={header} scroll={false} padded={false}>
      <FlatList
        data={displayed}
        keyExtractor={(item) => item.id}
        renderItem={renderMessage}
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
                {allMessages.length}
                {hasMore ? '+' : ''}
              </Text>
              <Text style={styles.summaryLabel}>Carregadas</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: t.colors.warning }]}>{pendingCount}</Text>
              <Text style={styles.summaryLabel}>Pendentes</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryNum, { color: t.colors.success }]}>{respondedCount}</Text>
              <Text style={styles.summaryLabel}>Respondidas</Text>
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
          ) : allMessages.length > 0 ? (
            <Text style={styles.allLoaded}>Todas as {allMessages.length} mensagens carregadas</Text>
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState
            icon="chatbubbles-outline"
            title="Sem mensagens"
            message={
              activeTab === 'pending' ? 'Não há mensagens à espera de resposta.' : 'Não há registos neste filtro.'
            }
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
    },
    cardDate: { ...t.type.caption, color: t.colors.textSubtle },
    subjectRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.xs,
      paddingHorizontal: t.space.md,
      paddingTop: t.space.sm,
      paddingBottom: t.space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.colors.divider,
    },
    subjectText: { ...t.type.bodyStrong, color: t.colors.text, flex: 1 },
    body: {
      padding: t.space.md,
      gap: t.space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.colors.divider,
    },
    messageBox: { backgroundColor: t.colors.surfaceMuted, borderRadius: t.radius.md, padding: t.space.sm },
    messageText: { ...t.type.body, color: t.colors.text },
    muted: { ...t.type.footnote, color: t.colors.textMuted },

    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm },
    actionBtn: { flex: 1, minWidth: 160 },

    allLoaded: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center' },
  });
