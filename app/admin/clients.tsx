/**
 * Admin — clientes.
 *
 * - Filtros: Todos (os vistos mais recentemente primeiro), Com saldo, Saldo baixo, Sem saldo,
 *   Suspensos, Só grátis, Plano antigo. O Início do painel abre esta lista já filtrada (?filtro=).
 * - 20 de cada vez, com "Carregar mais".
 * - Cada linha: saldo, carregadas, última compra e última vez visto. Toque → ficha do cliente.
 * - Procurar por ID.
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppHeader, Badge, Button, Card, Chip, EmptyState, Screen, SkeletonList, TextField } from '@/components/ui';
import { LOW_BALANCE, purchasesLabel } from '@/constants/credits';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import {
  AdminClientsService,
  ago,
  CLIENT_FILTERS,
  type ClientCursor,
  type ClientFilter,
  type ClientRow,
} from '@/services/AdminClientsService';
import { AdminUsersService } from '@/services/AdminUsersService';
import { showToast } from '@/utils/toast';
import { ADMIN_MAX_WIDTH } from './_layout';

const isFilter = (value: unknown): value is ClientFilter => CLIENT_FILTERS.some((f) => f.value === value);

export const clientRoute = (userId: string) => `/admin/users?id=${encodeURIComponent(userId)}` as Href;

export default function AdminClientsScreen() {
  const t = useTheme();
  const styles = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ filtro?: string }>();
  const [filter, setFilter] = useState<ClientFilter>(isFilter(params.filtro) ? params.filtro : 'all');
  const [rows, setRows] = useState<ClientRow[]>([]);
  const [cursor, setCursor] = useState<ClientCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(async (which: ClientFilter) => {
    try {
      const page = await AdminClientsService.loadPage(which);
      setRows(page.rows);
      setCursor(page.cursor);
      setHasMore(page.hasMore);
      setState('ready');
    } catch (error) {
      console.error('[AdminClients] Erro ao carregar:', error);
      setState('error');
    }
  }, []);

  useEffect(() => {
    let alive = true;
    AdminClientsService.loadPage(filter)
      .then((page) => {
        if (!alive) return;
        setRows(page.rows);
        setCursor(page.cursor);
        setHasMore(page.hasMore);
        setState('ready');
      })
      .catch((error) => {
        console.error('[AdminClients] Erro ao carregar:', error);
        if (alive) setState('error');
      });
    return () => {
      alive = false;
    };
  }, [filter]);

  const changeFilter = (next: ClientFilter) => {
    if (next === filter) return;
    setState('loading');
    setRows([]);
    setFilter(next);
  };

  const loadMore = async () => {
    if (!hasMore || loadingMore || !cursor) return;
    setLoadingMore(true);
    try {
      const page = await AdminClientsService.loadPage(filter, cursor);
      setRows((prev) => [...prev, ...page.rows.filter((row) => !prev.some((p) => p.userId === row.userId))]);
      setCursor(page.cursor);
      setHasMore(page.hasMore);
    } catch {
      showToast('Não foi possível carregar mais. Confirma a ligação e tenta outra vez.', { tone: 'danger' });
    } finally {
      setLoadingMore(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await load(filter);
    setRefreshing(false);
  };

  const openSearch = () => {
    const id = search.trim();
    if (!AdminUsersService.isValidUserId(id)) {
      showToast('Cola o ID completo do cliente.', { tone: 'danger' });
      return;
    }
    router.push(clientRoute(id));
  };

  const header = (
    <AppHeader title="Clientes" back backFallback="/admin">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filters}
        style={styles.constrained}
        accessibilityLabel="Filtrar clientes"
      >
        {CLIENT_FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => changeFilter(f.value)} />
        ))}
      </ScrollView>
    </AppHeader>
  );

  const renderRow = ({ item }: { item: ClientRow }) => {
    const balance = item.remaining;
    const badge = item.suspended
      ? { label: 'Suspenso', tone: 'danger' as const }
      : item.unlimitedUntil
        ? { label: 'Plano antigo', tone: 'success' as const }
        : balance === null
          ? { label: 'Ainda sem saldo', tone: 'neutral' as const }
          : balance === 0
            ? { label: 'Sem saldo', tone: 'danger' as const }
            : { label: purchasesLabel(balance), tone: balance <= LOW_BALANCE ? ('warning' as const) : ('primary' as const) };
    return (
      <Pressable
        onPress={() => router.push(clientRoute(item.userId))}
        accessibilityRole="button"
        accessibilityLabel={`Cliente ${item.userId}. ${badge.label}`}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.rowTexts}>
          <Text style={styles.rowId} numberOfLines={1}>
            {item.userId}
          </Text>
          <Text style={styles.rowMeta} numberOfLines={2}>
            {[
              item.loaded ? `carregou ${item.loaded}` : 'nunca carregou',
              `última compra ${ago(item.lastUsageAt)}`,
              `visto ${ago(item.lastSeenAt)}`,
            ].join(' · ')}
          </Text>
          {item.suspended && item.suspendReason ? (
            <Text style={[styles.rowMeta, { color: t.colors.danger }]} numberOfLines={1}>
              {item.suspendReason}
              {item.suspendedAt && item.lastSeenAt !== null && item.lastSeenAt < item.suspendedAt ? ' · ainda não viu a suspensão' : ''}
            </Text>
          ) : null}
        </View>
        <Badge label={badge.label} tone={badge.tone} />
        <Ionicons name="chevron-forward" size={18} color={t.colors.textSubtle} />
      </Pressable>
    );
  };

  return (
    <Screen header={header} scroll={false} padded={false}>
      <FlatList
        data={state === 'ready' ? rows : []}
        keyExtractor={(item) => item.userId}
        renderItem={renderRow}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[t.colors.primary]} tintColor={t.colors.primary} />}
        ListHeaderComponent={
          <Card>
            <TextField
              label="Procurar por ID"
              icon="search"
              placeholder="Cola aqui o ID do cliente..."
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={openSearch}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            <Button title="Abrir ficha" icon="person-outline" variant="secondary" onPress={openSearch} disabled={!search.trim()} />
          </Card>
        }
        ListEmptyComponent={
          state === 'loading' ? (
            <SkeletonList rows={5} />
          ) : state === 'error' ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Erro de ligação"
              message="Não foi possível ler os clientes. Confirma a internet e se as regras do Firebase estão publicadas."
              action={{ label: 'Tentar de novo', icon: 'refresh', onPress: () => { setState('loading'); void load(filter); } }}
            />
          ) : (
            <EmptyState icon="people-outline" title="Sem clientes neste filtro" />
          )
        }
        ListFooterComponent={
          hasMore ? (
            <Button title="Carregar mais" icon="chevron-down-outline" variant="secondary" onPress={loadMore} loading={loadingMore} />
          ) : rows.length ? (
            <Text style={styles.allLoaded}>{rows.length === 1 ? '1 cliente' : `${rows.length} clientes`}</Text>
          ) : undefined
        }
      />
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    constrained: { width: '100%', maxWidth: ADMIN_MAX_WIDTH, alignSelf: 'center' },
    filters: { gap: t.space.xs, paddingVertical: t.space.xs },
    list: { width: '100%', maxWidth: ADMIN_MAX_WIDTH, alignSelf: 'center', padding: t.space.md, gap: t.space.md },
    separator: { height: t.space.xs },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.md,
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.surface,
      minHeight: t.size.touch,
    },
    pressed: { opacity: 0.85 },
    rowTexts: { flex: 1, gap: 2 },
    rowId: { ...t.type.bodyStrong, color: t.colors.text },
    rowMeta: { ...t.type.footnote, color: t.colors.textMuted },
    allLoaded: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center' },
  });
