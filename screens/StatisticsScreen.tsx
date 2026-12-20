import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LineChart } from 'react-native-chart-kit';

import {
  AppHeader,
  Card,
  EmptyState,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SegmentedControl,
  SkeletonList,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { CartsStorage, type Cart } from '@/utils/carts-storage';
import { ComparisonsStorage, type Comparison } from '@/utils/comparisons-storage';
import { formatKz } from '@/utils/price';
import { ROUTES } from '@/utils/routes';
import { getSupermarketLogo } from '@/utils/supermarkets';

type PeriodType = 'daily' | 'weekly' | 'monthly' | 'yearly';
type IconName = ComponentProps<typeof Ionicons>['name'];

interface Statistics {
  totalComparisons: number;
  totalSaved: number;
  errorsFound: number;
  perfectMatches: number;
  totalCarts: number;
  totalSpent: number;
  supermarketStats: { name: string; count: number; errors: number; spent: number }[];
  topProducts: { name: string; quantity: number; spent: number }[];
  periodData: { labels: string[]; values: number[] };
}

const PERIOD_OPTIONS = [
  { value: 'daily', label: 'Diário' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'monthly', label: 'Mensal' },
  { value: 'yearly', label: 'Anual' },
] as const;

const PERIOD_TITLES: Record<PeriodType, string> = {
  daily: 'Últimos 7 dias',
  weekly: 'Últimas 8 semanas',
  monthly: 'Últimos 6 meses',
  yearly: 'Últimos 5 anos',
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const pad = (value: number) => value.toString().padStart(2, '0');

function getPeriodDates(period: PeriodType): Date[] {
  const now = new Date();
  const dates: Date[] = [];
  const steps = { daily: 7, weekly: 8, monthly: 6, yearly: 5 }[period];
  for (let i = steps - 1; i >= 0; i--) {
    const date = new Date(now);
    if (period === 'daily') date.setDate(date.getDate() - i);
    else if (period === 'weekly') date.setDate(date.getDate() - i * 7);
    else if (period === 'monthly') date.setMonth(date.getMonth() - i);
    else date.setFullYear(date.getFullYear() - i);
    dates.push(date);
  }
  return dates;
}

/** Início da semana (domingo), à meia-noite. */
function weekStart(date: Date): Date {
  const start = new Date(date);
  start.setDate(date.getDate() - date.getDay());
  start.setHours(0, 0, 0, 0);
  return start;
}

function formatPeriodLabel(date: Date, period: PeriodType): string {
  switch (period) {
    case 'daily':
      return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
    case 'weekly': {
      const start = weekStart(date);
      return `${pad(start.getDate())}/${pad(start.getMonth() + 1)}`;
    }
    case 'monthly':
      return `${pad(date.getMonth() + 1)}/${date.getFullYear().toString().slice(2)}`;
    case 'yearly':
      return date.getFullYear().toString();
  }
}

function isInPeriod(cartDate: string, target: Date, period: PeriodType): boolean {
  const cart = new Date(cartDate);
  switch (period) {
    case 'daily':
      return cart.toDateString() === target.toDateString();
    case 'weekly':
      return weekStart(cart).getTime() === weekStart(target).getTime();
    case 'monthly':
      return cart.getMonth() === target.getMonth() && cart.getFullYear() === target.getFullYear();
    case 'yearly':
      return cart.getFullYear() === target.getFullYear();
  }
}

function computeStatistics(comparisons: Comparison[], carts: Cart[], period: PeriodType): Statistics {
  // Diferenças positivas = cobrado a mais: é o dinheiro que a conferência te poupou
  const totalSaved = comparisons.reduce((sum, comp) => sum + (comp.difference > 0 ? comp.difference : 0), 0);
  const totalSpent = carts.reduce((sum, cart) => sum + cart.total, 0);
  const errorsFound = comparisons.filter((comp) => !comp.matches).length;
  const perfectMatches = comparisons.filter((comp) => comp.matches).length;

  const supermarketMap = new Map<string, { count: number; errors: number; spent: number }>();
  comparisons.forEach((comp) => {
    const current = supermarketMap.get(comp.supermarket) || { count: 0, errors: 0, spent: 0 };
    const cart = carts.find((c) => c.id === comp.cartId);
    supermarketMap.set(comp.supermarket, {
      count: current.count + 1,
      errors: current.errors + (!comp.matches && comp.difference > 0 ? 1 : 0),
      spent: current.spent + (cart?.total || 0),
    });
  });
  const supermarketStats = Array.from(supermarketMap.entries())
    .map(([name, data]) => ({ name, ...data }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const productMap = new Map<string, { quantity: number; spent: number }>();
  carts.forEach((cart) => {
    cart.items.forEach((item) => {
      const current = productMap.get(item.name) || { quantity: 0, spent: 0 };
      productMap.set(item.name, {
        quantity: current.quantity + item.quantity,
        spent: current.spent + item.price * item.quantity,
      });
    });
  });
  const topProducts = Array.from(productMap.entries())
    .map(([name, data]) => ({ name, ...data }))
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 10);

  const periodDates = getPeriodDates(period);
  const periodData = {
    labels: periodDates.map((date) => formatPeriodLabel(date, period)),
    values: periodDates.map((date) =>
      carts.filter((cart) => isInPeriod(cart.date, date, period)).reduce((sum, cart) => sum + cart.total, 0)
    ),
  };

  return {
    totalComparisons: comparisons.length,
    totalSaved,
    errorsFound,
    perfectMatches,
    totalCarts: carts.length,
    totalSpent,
    supermarketStats,
    topProducts,
    periodData,
  };
}

/** As funções de cor do gráfico recebem uma opacidade: converte a cor do tema (#RRGGBB) em rgba. */
function withOpacity(hex: string, opacity: number): string {
  const value = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}

function formatAxisValue(value: string): string {
  const num = parseFloat(value);
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(0)}K`;
  return num.toFixed(0);
}

export default function StatisticsScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { width } = useWindowDimensions();
  const [period, setPeriod] = useState<PeriodType>('monthly');
  const [data, setData] = useState<{ comparisons: Comparison[]; carts: Cart[] } | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        try {
          const [comparisons, carts] = await Promise.all([
            ComparisonsStorage.getAllComparisons(),
            CartsStorage.getAllCarts(),
          ]);
          setData({ comparisons, carts });
        } catch (error) {
          console.error('Erro ao carregar estatísticas:', error);
          setData({ comparisons: [], carts: [] });
        }
      })();
    }, [])
  );

  const stats = useMemo(
    () => (data ? computeStatistics(data.comparisons, data.carts, period) : null),
    [data, period]
  );

  const header = <AppHeader title="Estatísticas" subtitle="Quanto gastas e onde" />;

  if (!stats) {
    return (
      <Screen insideTabs header={header}>
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  if (stats.totalCarts === 0 && stats.totalComparisons === 0) {
    return (
      <Screen insideTabs header={header}>
        <EmptyState
          icon="stats-chart-outline"
          title="Ainda não há estatísticas"
          message="Cria carrinhos e confere os talões. Aqui vais ver quanto gastas, onde compras e quanto poupaste."
          action={{ label: 'Ir para o Início', icon: 'home-outline', onPress: () => router.push(ROUTES.home) }}
        />
      </Screen>
    );
  }

  const accuracy = stats.totalComparisons ? Math.round((stats.perfectMatches / stats.totalComparisons) * 100) : null;
  const hasPeriodSpending = stats.periodData.values.some((value) => value > 0);
  // Margens do ecrã e do cartão (space.md de cada lado, duas vezes)
  const chartWidth = Math.max(0, width - theme.space.md * 4);

  return (
    <Screen insideTabs header={header}>
      <View style={styles.grid}>
        <StatCard
          icon="shield-checkmark-outline"
          color={theme.colors.success}
          label="Poupado"
          hint="Cobranças a mais que apanhaste"
          value={<Money value={stats.totalSaved} size="subtitle" tone="success" />}
        />
        <StatCard
          icon="wallet-outline"
          color={theme.colors.primary}
          label="Gasto total"
          hint={plural(stats.totalCarts, 'carrinho', 'carrinhos')}
          value={<Money value={stats.totalSpent} size="subtitle" />}
        />
        <StatCard
          icon="alert-circle-outline"
          color={theme.colors.danger}
          label="Erros"
          hint="Talões que não batiam certo"
          value={<Text style={styles.statNumber}>{stats.errorsFound}</Text>}
        />
        <StatCard
          icon="checkmark-circle-outline"
          color={theme.colors.primary}
          label="Acerto"
          hint="Talões certos"
          value={<Text style={styles.statNumber}>{accuracy === null ? '—' : `${accuracy}%`}</Text>}
        />
      </View>

      <View>
        <SectionHeader title="Gastos por período" />
        <Card>
          <SegmentedControl options={PERIOD_OPTIONS} value={period} onChange={setPeriod} accessibilityLabel="Período" />
          <Text style={styles.periodTitle}>{PERIOD_TITLES[period]}</Text>
          {hasPeriodSpending ? (
            <LineChart
              data={{ labels: stats.periodData.labels, datasets: [{ data: stats.periodData.values }] }}
              width={chartWidth}
              height={220}
              chartConfig={{
                backgroundGradientFrom: theme.colors.surface,
                backgroundGradientFromOpacity: 0,
                backgroundGradientTo: theme.colors.surface,
                backgroundGradientToOpacity: 0,
                decimalPlaces: 0,
                color: (opacity = 1) => withOpacity(theme.colors.primary, opacity),
                labelColor: (opacity = 1) => withOpacity(theme.colors.textMuted, opacity),
                propsForLabels: { fontSize: 13 },
                propsForDots: { r: '4', strokeWidth: '2', stroke: theme.colors.primary },
                propsForBackgroundLines: { strokeDasharray: '', stroke: theme.colors.divider },
              }}
              bezier
              fromZero
              style={styles.chart}
              formatYLabel={formatAxisValue}
            />
          ) : (
            <View style={styles.noData}>
              <Ionicons name="calendar-outline" size={28} color={theme.colors.textSubtle} />
              <Text style={styles.noDataText}>Sem compras neste período.</Text>
            </View>
          )}
        </Card>
      </View>

      <View>
        <SectionHeader title="Resumo" />
        <Card padding="none">
          <ListItem icon="cart-outline" title="Carrinhos" trailing={String(stats.totalCarts)} divider />
          <ListItem
            leading={<RowIcon name="checkmark-done-outline" color={theme.colors.success} soft={theme.colors.successSoft} />}
            title="Conferências certas"
            trailing={String(stats.perfectMatches)}
            divider
          />
          <ListItem
            leading={<RowIcon name="close-circle-outline" color={theme.colors.danger} soft={theme.colors.dangerSoft} />}
            title="Conferências com erro"
            trailing={String(stats.errorsFound)}
          />
        </Card>
      </View>

      {stats.topProducts.length > 0 ? (
        <View>
          <SectionHeader title="Produtos que mais compras" />
          <Card padding="none">
            {stats.topProducts.map((product, index) => (
              <ListItem
                key={product.name}
                leading={
                  <View style={styles.rank}>
                    <Text style={styles.rankText}>{index + 1}</Text>
                  </View>
                }
                title={product.name}
                subtitle={plural(product.quantity, 'unidade', 'unidades')}
                trailing={<Money value={product.spent} size="body" />}
                divider={index < stats.topProducts.length - 1}
              />
            ))}
          </Card>
        </View>
      ) : null}

      {stats.supermarketStats.length > 0 ? (
        <View>
          <SectionHeader title="Supermercados" />
          <Card padding="none">
            {stats.supermarketStats.map((market, index) => {
              const marketAccuracy = market.count > 0 ? Math.round(((market.count - market.errors) / market.count) * 100) : 0;
              return (
                <ListItem
                  key={market.name}
                  leading={
                    <View style={styles.logoBox}>
                      <Image source={getSupermarketLogo(market.name)} style={styles.logo} contentFit="contain" />
                    </View>
                  }
                  title={market.name}
                  subtitle={`${plural(market.count, 'conferência', 'conferências')} · ${formatKz(market.spent)}`}
                  trailing={
                    <>
                      <Text style={[styles.accuracy, { color: market.errors === 0 ? theme.colors.success : theme.colors.danger }]}>
                        {marketAccuracy}%
                      </Text>
                      <Text style={styles.accuracyLabel}>certos</Text>
                    </>
                  }
                  divider={index < stats.supermarketStats.length - 1}
                />
              );
            })}
          </Card>
        </View>
      ) : null}
    </Screen>
  );
}

function StatCard({
  icon,
  color,
  label,
  hint,
  value,
}: {
  icon: IconName;
  color: string;
  label: string;
  hint: string;
  value: ReactNode;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Card style={styles.statCard}>
      <View style={styles.statTop}>
        <Ionicons name={icon} size={22} color={color} />
        <Text style={styles.statLabel} numberOfLines={1}>
          {label}
        </Text>
      </View>
      {value}
      <Text style={styles.statHint} numberOfLines={2}>
        {hint}
      </Text>
    </Card>
  );
}

function RowIcon({ name, color, soft }: { name: IconName; color: string; soft: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.rowIcon, { backgroundColor: soft }]}>
      <Ionicons name={name} size={20} color={color} />
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm },
    statCard: { flexBasis: '46%', flexGrow: 1, gap: t.space.xxs },
    statTop: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs },
    statLabel: { ...t.type.footnote, fontWeight: '600', color: t.colors.textMuted, flexShrink: 1 },
    statNumber: { ...t.type.subtitle, color: t.colors.text, fontVariant: ['tabular-nums'] },
    statHint: { ...t.type.caption, color: t.colors.textSubtle },
    periodTitle: { ...t.type.footnote, color: t.colors.textMuted },
    chart: { marginLeft: -t.space.xs },
    noData: { alignItems: 'center', gap: t.space.xs, paddingVertical: t.space.xl },
    noDataText: { ...t.type.footnote, color: t.colors.textMuted, textAlign: 'center' },
    rowIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    rank: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.primarySoft,
    },
    rankText: { ...t.type.footnote, fontWeight: '700', color: t.colors.primary },
    logoBox: {
      width: 40,
      height: 40,
      borderRadius: t.radius.sm,
      // Os logótipos têm fundo branco: a caixa fica branca também no modo escuro
      backgroundColor: '#FFFFFF',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 4,
    },
    logo: { width: '100%', height: '100%' },
    accuracy: { ...t.type.bodyStrong, fontVariant: ['tabular-nums'] },
    accuracyLabel: { ...t.type.caption, color: t.colors.textSubtle },
  });
