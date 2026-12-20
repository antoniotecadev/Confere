import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { LineChart } from 'react-native-chart-kit';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Money,
  Screen,
  SegmentedControl,
  Sheet,
  SkeletonList,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { FavoriteProduct, FavoritesService } from '@/services/FavoritesService';
import { ShoppingListService } from '@/services/ShoppingListService';
import { formatShortDate } from '@/utils/date';
import { formatKz } from '@/utils/price';
import { ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';

type Filter = 'all' | 'starred';

const FILTERS = [
  { value: 'all', label: 'Todos' },
  { value: 'starred', label: 'Com estrela' },
] as const;

/** Os gráficos pedem a cor como função da opacidade: converte um token "#RRGGBB" em rgba. */
const withOpacity = (hex: string) => (opacity = 1) => {
  const value = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
};

/** O histórico vem do mais recente para o mais antigo; a tendência e o gráfico precisam da ordem do tempo. */
const chronological = (product: FavoriteProduct) => [...product.priceHistory].reverse();

const TREND = {
  up: { label: 'A subir', tone: 'danger' },
  down: { label: 'A descer', tone: 'success' },
  stable: { label: 'Estável', tone: 'neutral' },
} as const;

export default function FavoritesScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useWindowDimensions();

  const [favorites, setFavorites] = useState<FavoriteProduct[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<FavoriteProduct | null>(null);

  useFocusEffect(
    useCallback(() => {
      // Mínimo de 2 compras para um produto contar como frequente
      void FavoritesService.detectFrequentProducts(2).then(setFavorites);
    }, [])
  );

  const handleToggleFavorite = async (product: FavoriteProduct) => {
    // Muda logo no ecrã; o armazenamento atualiza a seguir
    setFavorites((current) =>
      current?.map((p) => (p.name === product.name ? { ...p, isMarkedFavorite: !p.isMarkedFavorite } : p)) ?? null
    );
    await FavoritesService.toggleFavorite(product.name);
  };

  const handleAddToList = async (product: FavoriteProduct) => {
    try {
      await ShoppingListService.addItem(product.name, 1);
      showToast(`${product.name} está na lista`, {
        tone: 'success',
        action: { label: 'Ver lista', onPress: () => router.push(ROUTES.shoppingList as Href) },
      });
    } catch {
      showToast('Não foi possível pôr na lista. Tenta de novo.', { tone: 'danger' });
    }
  };

  const handleViewEvolution = async (product: FavoriteProduct) => {
    const evolution = await FavoritesService.getPriceEvolution(product.name, 6);
    if (evolution.length === 0) {
      showToast('Ainda não há preços suficientes para ver a evolução.');
      return;
    }
    setSelected(product);
  };

  const renderChart = (product: FavoriteProduct) => {
    const points = chronological(product).slice(-10);
    if (points.length < 2) {
      return <Text style={styles.muted}>Precisas de mais compras deste produto para ver o gráfico.</Text>;
    }
    const chartWidth = Math.min(width, 640) - theme.space.lg * 2;
    return (
      <LineChart
        data={{
          labels: points.map((_, index) => (index === 0 ? 'Início' : index === points.length - 1 ? 'Agora' : '')),
          datasets: [{ data: points.map((p) => p.price), color: withOpacity(theme.colors.primary), strokeWidth: 2 }],
        }}
        width={chartWidth}
        height={220}
        chartConfig={{
          backgroundColor: theme.colors.surface,
          backgroundGradientFrom: theme.colors.surface,
          backgroundGradientTo: theme.colors.surface,
          decimalPlaces: 0,
          color: withOpacity(theme.colors.primary),
          labelColor: withOpacity(theme.colors.textMuted),
          propsForDots: { r: '4', strokeWidth: '2', stroke: theme.colors.primary },
          propsForBackgroundLines: { strokeDasharray: '', stroke: theme.colors.divider },
        }}
        bezier
        style={styles.chart}
      />
    );
  };

  const renderProduct = ({ item }: { item: FavoriteProduct }) => {
    const trend = TREND[FavoritesService.calculatePriceTrend(chronological(item))];
    return (
      <Card>
        <View style={styles.titleRow}>
          <View style={styles.titleTexts}>
            <Text style={styles.name} numberOfLines={2}>
              {item.name}
            </Text>
            <Text style={styles.muted}>
              Em {item.frequency} de {item.totalPurchases} compras ({item.frequencyPercentage}%)
            </Text>
          </View>
          <IconButton
            icon={item.isMarkedFavorite ? 'star' : 'star-outline'}
            label={item.isMarkedFavorite ? 'Tirar a estrela' : 'Marcar com estrela'}
            color={item.isMarkedFavorite ? theme.colors.warning : theme.colors.textSubtle}
            onPress={() => handleToggleFavorite(item)}
          />
        </View>

        <View style={styles.stats}>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Último preço</Text>
            <Money value={item.lastPrice} size="bodyStrong" />
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Preço médio</Text>
            <Money value={item.averagePrice} size="bodyStrong" />
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Tendência</Text>
            <Badge label={trend.label} tone={trend.tone} />
          </View>
        </View>

        {item.lowestPrice !== item.highestPrice ? (
          <Text style={styles.muted}>
            Pagaste entre {formatKz(item.lowestPrice)} e {formatKz(item.highestPrice)}
          </Text>
        ) : null}

        <View style={styles.actions}>
          <Button
            title="Ver preços"
            icon="stats-chart-outline"
            variant="secondary"
            size="small"
            onPress={() => handleViewEvolution(item)}
            style={styles.action}
          />
          <Button
            title="Pôr na lista"
            icon="add"
            variant="secondary"
            size="small"
            onPress={() => handleAddToList(item)}
            style={styles.action}
          />
        </View>
      </Card>
    );
  };

  const displayed = filter === 'starred' ? (favorites ?? []).filter((p) => p.isMarkedFavorite) : (favorites ?? []);
  const hasFavorites = !!favorites && favorites.length > 0;

  return (
    <Screen
      scroll={false}
      padded={false}
      header={
        <AppHeader title="Favoritos" back backFallback={ROUTES.more as Href}>
          {hasFavorites ? (
            <SegmentedControl
              options={FILTERS}
              value={filter}
              onChange={setFilter}
              accessibilityLabel="Mostrar produtos"
            />
          ) : null}
        </AppHeader>
      }
    >
      {favorites === null ? (
        <View style={styles.padded}>
          <SkeletonList rows={4} />
        </View>
      ) : !hasFavorites ? (
        <EmptyState
          icon="heart-outline"
          title="Ainda não há favoritos"
          message="Os produtos que compras pelo menos 2 vezes aparecem aqui sozinhos. Continua a registar as tuas compras."
        />
      ) : (
        <FlatList
          data={displayed}
          keyExtractor={(item) => item.name}
          renderItem={renderProduct}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={
            <Text style={styles.intro}>
              {filter === 'starred'
                ? 'Só os produtos que marcaste com estrela.'
                : 'Produtos que mais aparecem nas tuas últimas 10 compras. Toca na estrela para marcar os teus preferidos.'}
            </Text>
          }
          ListEmptyComponent={
            <EmptyState
              icon="star-outline"
              title="Nenhum produto com estrela"
              message="Toca na estrela de um produto para o marcar como favorito."
              action={{ label: 'Ver todos', onPress: () => setFilter('all') }}
            />
          }
        />
      )}

      <Sheet
        visible={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name}
        subtitle="Evolução do preço"
      >
        {selected ? (
          <View style={styles.sheetBody}>
            {renderChart(selected)}
            <View style={styles.stats}>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>Média</Text>
                <Money value={selected.averagePrice} size="bodyStrong" />
              </View>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>Mais baixo</Text>
                <Money value={selected.lowestPrice} size="bodyStrong" tone="success" />
              </View>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>Mais alto</Text>
                <Money value={selected.highestPrice} size="bodyStrong" tone="danger" />
              </View>
            </View>
            <Text style={styles.muted}>
              Última compra: {formatShortDate(selected.lastPurchaseDate)} por {formatKz(selected.lastPrice)}
            </Text>
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    padded: { padding: t.space.md },
    list: { padding: t.space.md, gap: t.space.sm, paddingBottom: t.space.xxl },
    intro: { ...t.type.footnote, color: t.colors.textMuted, marginBottom: t.space.xxs },
    titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.xs },
    titleTexts: { flex: 1, gap: 2 },
    name: { ...t.type.bodyStrong, color: t.colors.text, textTransform: 'capitalize' },
    muted: { ...t.type.footnote, color: t.colors.textMuted },
    stats: { flexDirection: 'row', gap: t.space.sm },
    stat: { flex: 1, gap: t.space.xxs },
    statLabel: { ...t.type.caption, color: t.colors.textMuted },
    actions: { flexDirection: 'row', gap: t.space.xs },
    action: { flex: 1 },
    chart: { borderRadius: t.radius.md, marginLeft: -t.space.xs },
    sheetBody: { gap: t.space.md },
  });
