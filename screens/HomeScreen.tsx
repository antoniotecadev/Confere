import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { AccessBanner } from '@/components/AccessBanner';
import { InstallAppCard } from '@/components/InstallApp';
import { NotificationsCard } from '@/components/NotificationsCard';
import {
  AppHeader,
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { BudgetService, type BudgetStats } from '@/services/BudgetService';
import { CartsStorage, type Cart } from '@/utils/carts-storage';
import { ComparisonsStorage, type Comparison } from '@/utils/comparisons-storage';
import { formatShortDate, isThisMonth, monthName } from '@/utils/date';
import { requireNewPurchase } from '@/utils/purchase';
import { formatKz } from '@/utils/price';
import { cartRoute, checkCartRoute, ROUTES } from '@/utils/routes';
import { getSupermarketLogo } from '@/utils/supermarkets';
import { showToast } from '@/utils/toast';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export default function HomeScreen() {
  const styles = useThemedStyles(makeStyles);
  const [carts, setCarts] = useState<Cart[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [budget, setBudget] = useState<BudgetStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [menuCart, setMenuCart] = useState<Cart | null>(null);

  const load = useCallback(async () => {
    try {
      const [stored, comparisons, stats] = await Promise.all([
        CartsStorage.getAllCarts(),
        ComparisonsStorage.getAllComparisons(),
        BudgetService.getBudgetStats(),
      ]);
      setCarts([...stored].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));
      setChecked(new Set(comparisons.map((comparison) => comparison.cartId)));
      setBudget(stats);
    } catch (error) {
      console.error('Erro ao carregar carrinhos:', error);
      setCarts([]);
    }
  }, []);

  // Ao sair da apresentação o Início é montado sem receber "focus": carrega também na montagem
  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);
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

  const createCart = async () => {
    if (!(await requireNewPurchase())) return;
    router.push(ROUTES.newCart);
  };

  const deleteCart = async (cart: Cart) => {
    setMenuCart(null);
    const comparison: Comparison | null = await ComparisonsStorage.getComparisonByCartId(cart.id);
    try {
      await CartsStorage.deleteCart(cart.id);
      await ComparisonsStorage.deleteComparison(cart.id);
    } catch (error) {
      console.error('Erro ao apagar carrinho:', error);
      showToast('Não foi possível apagar o carrinho.', { tone: 'danger' });
      return;
    }
    await load();
    showToast(`Carrinho ${cart.supermarket} apagado`, {
      action: {
        label: 'Desfazer',
        onPress: async () => {
          await CartsStorage.saveCart(cart);
          if (comparison) await ComparisonsStorage.saveComparison(comparison);
          await load();
        },
      },
    });
  };

  const monthCarts = (carts ?? []).filter((cart) => isThisMonth(cart.date));
  const monthTotal = monthCarts.reduce((sum, cart) => sum + cart.total, 0);
  const subtitle = monthCarts.length
    ? `Em ${monthName()}: ${formatKz(monthTotal)} em ${plural(monthCarts.length, 'compra', 'compras')}`
    : 'Cria um carrinho quando chegares ao supermercado.';

  const hasCarts = !!carts?.length;

  const header = (
    <View style={styles.headerContent}>
      <InstallAppCard />
      <NotificationsCard />
      <AccessBanner />
      {budget ? <BudgetCard stats={budget} /> : null}
      {hasCarts ? (
        <>
          <Button title="Novo carrinho" icon="add" onPress={createCart} />
          <SectionHeader title="Os teus carrinhos" style={styles.sectionHeader} />
        </>
      ) : null}
    </View>
  );

  return (
    <Screen
      insideTabs
      scroll={false}
      padded={false}
      header={<AppHeader title="Os meus carrinhos" subtitle={carts ? subtitle : undefined} />}
    >
      <FlatList
        data={carts ?? []}
        keyExtractor={(cart) => cart.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={header}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        renderItem={({ item }) => (
          <CartRow
            cart={item}
            checked={checked.has(item.id)}
            onOpen={() => router.push(cartRoute(item.id))}
            onMenu={() => setMenuCart(item)}
          />
        )}
        ListEmptyComponent={
          carts === null ? (
            <SkeletonList rows={3} />
          ) : (
            <EmptyState
              icon="cart-outline"
              title="Ainda não tens carrinhos"
              message="No supermercado, cria um carrinho e vai juntando os produtos. No fim, confere se o talão bate certo."
              action={{ label: 'Novo carrinho', icon: 'add', onPress: createCart }}
            />
          )
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        showsVerticalScrollIndicator={false}
      />

      <Sheet visible={!!menuCart} onClose={() => setMenuCart(null)} title={menuCart?.supermarket}>
        {menuCart ? (
          <Card padding="none">
            <ListItem
              icon="open-outline"
              title="Abrir carrinho"
              divider
              onPress={() => {
                setMenuCart(null);
                router.push(cartRoute(menuCart.id));
              }}
            />
            <ListItem
              icon="receipt-outline"
              title={checked.has(menuCart.id) ? 'Ver conferência do talão' : 'Conferir talão'}
              divider
              onPress={() => {
                setMenuCart(null);
                router.push(checkCartRoute(menuCart.id));
              }}
            />
            <ListItem
              icon="trash-outline"
              title="Apagar carrinho"
              subtitle="Podes desfazer logo a seguir"
              destructive
              onPress={() => deleteCart(menuCart)}
            />
          </Card>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function CartRow({
  cart,
  checked,
  onOpen,
  onMenu,
}: {
  cart: Cart;
  checked: boolean;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const count = cart.items.length;
  return (
    <View style={styles.cartRow}>
      <Pressable
        onPress={onOpen}
        onLongPress={onMenu}
        accessibilityRole="button"
        accessibilityLabel={`Carrinho ${cart.supermarket}, ${formatShortDate(cart.date)}, ${plural(count, 'produto', 'produtos')}, ${formatKz(cart.total)}`}
        style={({ pressed }) => [styles.cartMain, pressed && styles.pressed]}
      >
        <View style={styles.logoBox}>
          <Image source={getSupermarketLogo(cart.supermarket)} style={styles.logo} contentFit="contain" />
        </View>
        <View style={styles.cartTexts}>
          <Text style={styles.cartName} numberOfLines={1}>
            {cart.supermarket}
          </Text>
          <Text style={styles.cartMeta} numberOfLines={1}>
            {formatShortDate(cart.date)} · {plural(count, 'produto', 'produtos')}
          </Text>
          <Badge label={checked ? 'Conferido' : 'Por conferir'} tone={checked ? 'success' : 'neutral'} />
        </View>
        <Money value={cart.total} size="bodyStrong" />
      </Pressable>
      <IconButton icon="ellipsis-vertical" label={`Opções do carrinho ${cart.supermarket}`} onPress={onMenu} size={20} />
    </View>
  );
}

/** Faixa do orçamento do mês: substitui o alerta que aparecia sempre que se entrava no Início. */
function BudgetCard({ stats }: { stats: BudgetStats }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const percentage = Math.max(0, Math.round(stats.percentage));
  const tone = stats.isOverBudget ? 'danger' : percentage >= 80 ? 'warning' : 'primary';
  const color = { danger: theme.colors.danger, warning: theme.colors.warning, primary: theme.colors.primary }[tone];
  const message = stats.isOverBudget
    ? `Passaste o orçamento em ${formatKz(Math.abs(stats.remaining))}`
    : `Ainda tens ${formatKz(stats.remaining)}${stats.daysRemaining > 0 ? ` · cerca de ${formatKz(Math.max(0, Math.floor(stats.suggestedDailyLimit)))} por dia` : ''}`;

  return (
    <Card onPress={() => router.push(ROUTES.budget)} accessibilityLabel={`Orçamento de ${monthName()}. ${message}`}>
      <View style={styles.budgetTop}>
        <Text style={styles.budgetLabel}>Orçamento de {monthName()}</Text>
        <Text style={[styles.budgetPercent, { color }]}>{percentage}%</Text>
      </View>
      <View style={styles.budgetAmounts}>
        <Money value={stats.spent} size="subtitle" />
        <Text style={styles.budgetOf}> de {formatKz(stats.budget)}</Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(100, percentage)}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.budgetMessage, tone !== 'primary' && { color }]}>{message}</Text>
    </Card>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    list: { paddingHorizontal: t.space.md, paddingTop: t.space.xs, paddingBottom: t.space.xl, flexGrow: 1 },
    headerContent: { gap: t.space.md, marginBottom: t.space.xs },
    sectionHeader: { marginTop: t.space.xs, marginBottom: -t.space.xs },
    separator: { height: t.space.xs },
    cartRow: {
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
    cartMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.sm, padding: t.space.sm, paddingRight: t.space.xs },
    pressed: { backgroundColor: t.colors.surfacePressed },
    logoBox: {
      width: 56,
      height: 56,
      borderRadius: t.radius.md,
      backgroundColor: '#FFFFFF',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 6,
    },
    logo: { width: '100%', height: '100%' },
    cartTexts: { flex: 1, gap: 3 },
    cartName: { ...t.type.bodyStrong, color: t.colors.text },
    cartMeta: { ...t.type.footnote, color: t.colors.textMuted },
    budgetTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    budgetLabel: { ...t.type.footnote, fontWeight: '600', color: t.colors.textMuted },
    budgetPercent: { ...t.type.bodyStrong },
    budgetAmounts: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' },
    budgetOf: { ...t.type.footnote, color: t.colors.textMuted },
    track: { height: 8, borderRadius: 4, backgroundColor: t.colors.surfaceMuted, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 4 },
    budgetMessage: { ...t.type.footnote, color: t.colors.textMuted },
  });
