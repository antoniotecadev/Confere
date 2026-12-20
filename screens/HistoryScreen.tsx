import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Badge,
  Card,
  EmptyState,
  IconButton,
  ListItem,
  Money,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonList,
  TextField,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';
import { ComparisonsStorage, type Comparison } from '@/utils/comparisons-storage';
import { formatShortDate } from '@/utils/date';
import { formatKz } from '@/utils/price';
import { checkCartRoute, ROUTES } from '@/utils/routes';
import { getSupermarketLogo } from '@/utils/supermarkets';
import { showToast } from '@/utils/toast';

type FilterType = 'all' | 'correct' | 'errors';

// Cobrado a menos conta como "correcto": o cliente não perdeu dinheiro
const isCorrect = (comparison: Comparison) => comparison.matches || comparison.difference < 0;
const isError = (comparison: Comparison) => !comparison.matches && comparison.difference > 0;

export default function HistoryScreen() {
  const styles = useThemedStyles(makeStyles);
  const [comparisons, setComparisons] = useState<Comparison[] | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [menuComparison, setMenuComparison] = useState<Comparison | null>(null);

  const load = useCallback(async () => {
    try {
      const all = await ComparisonsStorage.getAllComparisons();
      setComparisons([...all].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
    } catch (error) {
      console.error('Erro ao carregar histórico:', error);
      setComparisons([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const filtered = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return (comparisons ?? []).filter((comparison) => {
      if (query && !comparison.supermarket.toLowerCase().includes(query)) return false;
      if (filter === 'correct') return isCorrect(comparison);
      if (filter === 'errors') return isError(comparison);
      return true;
    });
  }, [comparisons, searchQuery, filter]);

  const all = comparisons ?? [];
  const filterOptions = [
    { value: 'all', label: `Todos (${all.length})` },
    { value: 'correct', label: `Correctos (${all.filter(isCorrect).length})` },
    { value: 'errors', label: `Erros (${all.filter(isError).length})` },
  ] as const;

  const openComparison = (comparison: Comparison) => {
    setMenuComparison(null);
    router.push(checkCartRoute(comparison.cartId));
  };

  const deleteComparison = async (comparison: Comparison) => {
    setMenuComparison(null);
    try {
      await ComparisonsStorage.deleteComparison(comparison.cartId);
    } catch (error) {
      console.error('Erro ao apagar conferência:', error);
      showToast('Não foi possível apagar a conferência.', { tone: 'danger' });
      return;
    }
    await load();
    showToast(`Conferência ${comparison.supermarket} apagada`, {
      action: {
        label: 'Desfazer',
        onPress: async () => {
          await ComparisonsStorage.saveComparison(comparison);
          await load();
        },
      },
    });
  };

  const hasComparisons = all.length > 0;
  const isFiltering = !!searchQuery.trim() || filter !== 'all';

  const header = (
    <AppHeader title="Conferências" subtitle="Os talões que já conferiste">
      {hasComparisons ? (
        <View style={styles.controls}>
          <TextField
            icon="search"
            placeholder="Procurar supermercado"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Procurar supermercado"
            accessory={
              searchQuery ? <IconButton icon="close-circle" label="Limpar pesquisa" onPress={() => setSearchQuery('')} size={20} /> : null
            }
          />
          <SegmentedControl options={filterOptions} value={filter} onChange={setFilter} accessibilityLabel="Filtrar conferências" />
        </View>
      ) : null}
    </AppHeader>
  );

  return (
    <Screen insideTabs scroll={false} padded={false} header={header}>
      <FlatList
        data={filtered}
        keyExtractor={(comparison) => comparison.id}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        renderItem={({ item }) => (
          <ComparisonRow comparison={item} onOpen={() => openComparison(item)} onMenu={() => setMenuComparison(item)} />
        )}
        ListEmptyComponent={
          comparisons === null ? (
            <SkeletonList rows={4} />
          ) : isFiltering && hasComparisons ? (
            <EmptyState
              icon="search-outline"
              title="Nenhuma conferência encontrada"
              message="Experimenta outro nome ou mostra todas."
              action={{
                label: 'Mostrar todas',
                onPress: () => {
                  setSearchQuery('');
                  setFilter('all');
                },
              }}
            />
          ) : (
            <EmptyState
              icon="receipt-outline"
              title="Ainda não conferiste nenhum talão"
              message="No fim das compras, abre o carrinho e confere se o total do talão bate certo. As conferências ficam aqui."
              action={{ label: 'Ir para o Início', icon: 'home-outline', onPress: () => router.push(ROUTES.home) }}
            />
          )
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />

      <Sheet
        visible={!!menuComparison}
        onClose={() => setMenuComparison(null)}
        title={menuComparison?.supermarket}
        subtitle={menuComparison ? formatShortDate(menuComparison.date) : undefined}
      >
        {menuComparison ? (
          <Card padding="none">
            <ListItem
              icon="receipt-outline"
              title="Ver conferência"
              subtitle="Totais e fotos do talão"
              divider
              onPress={() => openComparison(menuComparison)}
            />
            <ListItem
              icon="trash-outline"
              title="Apagar conferência"
              subtitle="O carrinho fica guardado. Podes desfazer logo a seguir"
              destructive
              onPress={() => deleteComparison(menuComparison)}
            />
          </Card>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function ComparisonRow({
  comparison,
  onOpen,
  onMenu,
}: {
  comparison: Comparison;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { matches, difference } = comparison;
  const overcharged = !matches && difference > 0;
  const status = matches ? 'Confere' : overcharged ? 'Diferença' : 'Cobrado a menos';
  const statusText = matches
    ? 'o talão confere'
    : `${overcharged ? 'cobrado a mais' : 'cobrado a menos'} ${formatKz(Math.abs(difference))}`;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onOpen}
        onLongPress={onMenu}
        accessibilityRole="button"
        accessibilityLabel={`Conferência ${comparison.supermarket}, ${formatShortDate(comparison.date)}, total ${formatKz(comparison.calculatedTotal ?? 0)}, ${statusText}`}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <View style={styles.logoBox}>
          <Image source={getSupermarketLogo(comparison.supermarket)} style={styles.logo} contentFit="contain" />
        </View>
        <View style={styles.texts}>
          <Text style={styles.name} numberOfLines={1}>
            {comparison.supermarket}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {formatShortDate(comparison.date)} · {formatKz(comparison.calculatedTotal ?? 0)}
          </Text>
          <View style={styles.statusLine}>
            <Badge label={status} tone={matches ? 'success' : overcharged ? 'danger' : 'primary'} />
            {!matches ? (
              <Money value={Math.abs(difference)} size="footnote" tone={overcharged ? 'danger' : 'primary'} style={styles.diff} />
            ) : null}
          </View>
        </View>
      </Pressable>
      <IconButton icon="ellipsis-vertical" label={`Opções da conferência ${comparison.supermarket}`} onPress={onMenu} size={20} />
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    controls: { gap: t.space.sm },
    list: { padding: t.space.md, flexGrow: 1 },
    separator: { height: t.space.xs },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: t.colors.surface,
      borderRadius: t.radius.lg,
      borderWidth: t.scheme === 'dark' ? StyleSheet.hairlineWidth : 0,
      borderColor: t.colors.border,
      paddingRight: t.space.xxs,
      overflow: 'hidden',
      ...t.shadow.card,
    },
    main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm, padding: t.space.sm, paddingRight: t.space.xs },
    pressed: { backgroundColor: t.colors.surfacePressed },
    logoBox: {
      width: 56,
      height: 56,
      borderRadius: t.radius.md,
      // Os logótipos têm fundo branco: a caixa fica branca também no modo escuro
      backgroundColor: '#FFFFFF',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 6,
    },
    logo: { width: '100%', height: '100%' },
    texts: { flex: 1, gap: 3 },
    name: { ...t.type.bodyStrong, color: t.colors.text },
    meta: { ...t.type.footnote, color: t.colors.textMuted, fontVariant: ['tabular-nums'] },
    statusLine: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs, flexWrap: 'wrap' },
    diff: { fontWeight: '600' },
  });
