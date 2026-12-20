import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { AppHeader, Badge, Card, EmptyState, IconButton, Money, Screen, SkeletonList, TextField } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { PriceComparisonService, type ProductPrice } from '@/services/PriceComparisonService';
import { formatShortDate } from '@/utils/date';
import { formatKz } from '@/utils/price';
import { ROUTES } from '@/utils/routes';
import { getSupermarketLogo } from '@/utils/supermarkets';

export default function PriceComparisonScreen() {
  const styles = useThemedStyles(makeStyles);
  // null = a carregar
  const [products, setProducts] = useState<ProductPrice[] | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useFocusEffect(
    useCallback(() => {
      PriceComparisonService.getProductPrices()
        .then(setProducts)
        .catch((error) => {
          console.error('Erro ao carregar produtos:', error);
          setProducts([]);
        });
    }, [])
  );

  // Mesma regra do PriceComparisonService.searchProduct, mas sobre a lista já carregada
  const filtered = useMemo(() => {
    if (!products) return [];
    const query = PriceComparisonService.normalizeProductName(searchQuery);
    if (!searchQuery.trim()) return products;
    return products.filter((product) =>
      PriceComparisonService.normalizeProductName(product.productName).includes(query)
    );
  }, [products, searchQuery]);

  const count = products?.length ?? 0;

  return (
    <Screen
      scroll={false}
      padded={false}
      header={
        <AppHeader title="Comparar preços" back backFallback={ROUTES.more}>
          {count > 0 ? (
            <TextField
              icon="search"
              placeholder="Procurar produto"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel="Procurar produto"
              accessory={
                searchQuery ? (
                  <IconButton icon="close-circle" label="Limpar pesquisa" size={20} onPress={() => setSearchQuery('')} />
                ) : null
              }
            />
          ) : null}
        </AppHeader>
      }
    >
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.productName}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          count > 0 && !searchQuery.trim() ? (
            <Text style={styles.intro}>
              {count === 1 ? '1 produto' : `${count} produtos`} com preços em 2 ou mais supermercados. Os preços
              vêm dos teus carrinhos.
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => <ProductCard product={item} />}
        ListEmptyComponent={
          products === null ? (
            <SkeletonList rows={4} />
          ) : searchQuery.trim() ? (
            <EmptyState
              icon="search-outline"
              title="Nenhum produto encontrado"
              message={`Não encontrámos "${searchQuery.trim()}". Experimenta outro nome.`}
            />
          ) : (
            <EmptyState
              icon="pricetags-outline"
              title="Ainda não há preços para comparar"
              message="Os preços aparecem aqui à medida que adicionas produtos aos teus carrinhos. Quando o mesmo produto estiver em carrinhos de 2 ou mais supermercados, vês aqui onde fica mais barato."
            />
          )
        }
      />
    </Screen>
  );
}

function ProductCard({ product }: { product: ProductPrice }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const savings = PriceComparisonService.calculatePotentialSavings(product);
  const difference = PriceComparisonService.calculatePriceDifference(product);
  const sorted = [...product.prices].sort((a, b) => a.price - b.price);
  const units = product.totalPurchases;

  return (
    <Card padding="none">
      <View style={styles.productHeader}>
        <Text style={styles.productName} accessibilityRole="header">
          {product.productName}
        </Text>
        <Text style={styles.meta}>
          Compraste {units} {units === 1 ? 'unidade' : 'unidades'}
        </Text>
        {savings > 0 ? (
          <View style={styles.savings}>
            <Ionicons name="trending-down" size={18} color={theme.colors.success} />
            <Text style={styles.savingsText}>
              Poupas até {formatKz(savings)} ({Math.round(difference)}%) no mais barato
            </Text>
          </View>
        ) : null}
      </View>

      {sorted.map((entry, index) => {
        const cheapest = index === 0 && savings > 0;
        const priciest = index === sorted.length - 1 && savings > 0;
        return (
          <View
            key={entry.supermarket}
            style={[styles.priceRow, index < sorted.length - 1 && styles.divider]}
            accessible
            accessibilityLabel={`${entry.supermarket}, ${formatKz(entry.price)}${cheapest ? ', mais barato' : ''}`}
          >
            <View style={styles.logoBox}>
              <Image source={getSupermarketLogo(entry.supermarket)} style={styles.logo} contentFit="contain" />
            </View>
            <View style={styles.priceTexts}>
              <Text style={styles.supermarket} numberOfLines={1}>
                {entry.supermarket}
              </Text>
              <Text style={styles.meta}>Última compra: {formatShortDate(entry.date)}</Text>
              {cheapest ? <Badge label="Mais barato" tone="success" /> : null}
            </View>
            <Money
              value={entry.price}
              size={cheapest ? 'subtitle' : 'bodyStrong'}
              tone={cheapest ? 'success' : priciest ? 'danger' : 'default'}
            />
          </View>
        );
      })}
    </Card>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    list: { padding: t.space.md, gap: t.space.sm, flexGrow: 1 },
    intro: { ...t.type.footnote, color: t.colors.textMuted },
    productHeader: { padding: t.space.md, paddingBottom: t.space.sm, gap: 4 },
    productName: { ...t.type.subtitle, color: t.colors.text },
    meta: { ...t.type.caption, color: t.colors.textMuted },
    savings: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: t.space.xxs },
    savingsText: { ...t.type.footnote, fontWeight: '600', flex: 1, color: t.colors.success },
    priceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      paddingHorizontal: t.space.md,
      paddingVertical: t.space.sm,
      minHeight: 56,
    },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.divider },
    // Caixa branca também no modo escuro: os logótipos foram feitos para fundo claro
    logoBox: {
      width: 40,
      height: 40,
      borderRadius: t.radius.sm,
      backgroundColor: '#FFFFFF',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 4,
    },
    logo: { width: '100%', height: '100%' },
    priceTexts: { flex: 1, gap: 2 },
    supermarket: { ...t.type.bodyStrong, color: t.colors.text },
  });
