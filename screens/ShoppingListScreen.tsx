import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  TextField,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { ProductByStore, ShoppingListItem, ShoppingListService } from '@/services/ShoppingListService';
import { formatKz, parsePrice } from '@/utils/price';
import { showToast } from '@/utils/toast';

interface Totals {
  total: number;
  itemsWithPrice: number;
  totalItems: number;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const daysAgoText = (days: number) => (days === 0 ? 'hoje' : days === 1 ? 'ontem' : `há ${days} dias`);

/** Igual à normalização do serviço: as sugestões vêm sem acentos, espaços nem maiúsculas. */
const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

export default function ShoppingListScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);

  const [items, setItems] = useState<ShoppingListItem[] | null>(null);
  const [totals, setTotals] = useState<Totals>({ total: 0, itemsWithPrice: 0, totalItems: 0 });
  const [suggestions, setSuggestions] = useState<{ name: string; count: number }[]>([]);

  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [expectedPrice, setExpectedPrice] = useState('');
  const [adding, setAdding] = useState(false);

  const [storeOptions, setStoreOptions] = useState<ProductByStore[]>([]);
  const [pendingName, setPendingName] = useState('');

  const load = useCallback(async () => {
    const [data, estimated] = await Promise.all([
      ShoppingListService.getItems(),
      ShoppingListService.getEstimatedTotal(),
    ]);
    setItems(data);
    setTotals(estimated);
  }, []);

  // Recarrega ao voltar ao separador: os Favoritos também põem produtos na lista
  useFocusEffect(
    useCallback(() => {
      void load();
      void ShoppingListService.getSuggestedProducts(10).then(setSuggestions);
    }, [load])
  );

  const resetForm = () => {
    setName('');
    setQuantity(1);
    setExpectedPrice('');
    setNameError(null);
  };

  const expectedValue = () => {
    const value = parsePrice(expectedPrice);
    return value > 0 ? value : null;
  };

  const handleAdd = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Escreve o nome do produto');
      return;
    }
    setAdding(true);
    try {
      const stores = await ShoppingListService.getProductByStores(trimmed);
      if (stores.length === 0) {
        await ShoppingListService.addItem(trimmed, quantity, 'un', expectedValue());
        resetForm();
        showToast(`${trimmed} está na lista`, { tone: 'success' });
        await load();
      } else {
        // Já foi comprado antes: a pessoa escolhe o supermercado para ver o preço de lá
        setPendingName(trimmed);
        setStoreOptions(stores);
      }
    } finally {
      setAdding(false);
    }
  };

  const closeStoreSheet = () => {
    setStoreOptions([]);
    setPendingName('');
  };

  const handleSelectStore = async (store: ProductByStore) => {
    const item = await ShoppingListService.addItem(pendingName, quantity, 'un', expectedValue());
    await ShoppingListService.updateItem(item.id, {
      suggestedPrice: store.price,
      lastStore: store.store,
      lastPurchaseDate: store.lastPurchaseDate,
      daysAgo: store.daysAgo,
      isOldData: store.daysAgo > 30,
    });
    showToast(`${pendingName} está na lista`, { tone: 'success' });
    closeStoreSheet();
    resetForm();
    await load();
  };

  const handleToggle = async (itemId: string) => {
    await ShoppingListService.toggleItem(itemId);
    await load();
  };

  const handleRemove = async (item: ShoppingListItem) => {
    await ShoppingListService.removeItem(item.id);
    await load();
    showToast(`${item.name} saiu da lista`, {
      action: {
        label: 'Desfazer',
        onPress: async () => {
          // O serviço não tem "repor": cria de novo e copia os dados antigos (preço, loja, marcado)
          const restored = await ShoppingListService.addItem(item.name, item.quantity, item.unit, item.expectedPrice);
          await ShoppingListService.updateItem(restored.id, { ...item, id: restored.id });
          await load();
        },
      },
    });
  };

  const handleClearChecked = (count: number) => {
    Alert.alert('Limpar o que já está no carrinho?', `${plural(count, 'produto sai', 'produtos saem')} da lista.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Limpar',
        style: 'destructive',
        onPress: async () => {
          await ShoppingListService.clearCheckedItems();
          await load();
        },
      },
    ]);
  };

  const handleClearAll = () => {
    Alert.alert('Limpar a lista?', 'Todos os produtos vão sair da lista.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Limpar lista',
        style: 'destructive',
        onPress: async () => {
          await ShoppingListService.clearAll();
          await load();
        },
      },
    ]);
  };

  const typed = normalize(name);
  const visibleSuggestions = (typed ? suggestions.filter((s) => s.name.includes(typed) && s.name !== typed) : suggestions).slice(0, 5);

  const renderPriceInfo = (item: ShoppingListItem) => {
    const expected = item.expectedPrice ?? 0;
    const suggested = item.suggestedPrice;

    if (expected > 0 && suggested !== null && suggested > expected) {
      const increase = ((suggested - expected) / expected) * 100;
      return (
        <View style={styles.infoRow}>
          <Ionicons name="trending-up" size={16} color={theme.colors.danger} />
          <Text style={[styles.infoText, styles.dangerText]}>
            Subiu {increase.toFixed(0)}%: esperavas {formatKz(expected)}, está ~{formatKz(suggested)}
          </Text>
        </View>
      );
    }
    if (expected > 0) {
      return (
        <View style={styles.infoRow}>
          <Ionicons name="checkmark-circle" size={16} color={theme.colors.success} />
          <Text style={[styles.infoText, styles.successText]}>
            Preço dentro do esperado ({formatKz(expected)}
            {suggested !== null ? `, está ~${formatKz(suggested)}` : ''})
          </Text>
        </View>
      );
    }
    if (suggested !== null) {
      return (
        <View style={styles.infoRow}>
          <Text style={styles.infoText}>
            ~{formatKz(suggested * item.quantity)}
            {item.lastStore ? ` · ${item.lastStore}` : ''}
            {item.lastStore && item.daysAgo !== null ? ` (${daysAgoText(item.daysAgo)})` : ''}
          </Text>
          {item.isOldData ? <Badge label="Preço antigo" tone="warning" /> : null}
        </View>
      );
    }
    return <Text style={styles.infoText}>Ainda sem preço</Text>;
  };

  const renderRow = (item: ShoppingListItem, index: number, list: ShoppingListItem[]) => (
    <View key={item.id} style={[styles.row, index < list.length - 1 && styles.divider]}>
      <Pressable
        onPress={() => handleToggle(item.id)}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: item.checked }}
        accessibilityLabel={item.name}
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
      >
        <View style={styles.check}>
          <Ionicons
            name={item.checked ? 'checkmark-circle' : 'ellipse-outline'}
            size={26}
            color={item.checked ? theme.colors.success : theme.colors.textSubtle}
          />
        </View>
        <View style={styles.rowTexts}>
          <Text style={[styles.itemName, item.checked && styles.itemNameChecked]} numberOfLines={2}>
            {item.name}
            {item.quantity > 1 ? <Text style={styles.quantity}> × {item.quantity}</Text> : null}
          </Text>
          {!item.checked ? renderPriceInfo(item) : null}
        </View>
      </Pressable>
      <IconButton
        icon="trash-outline"
        label={`Tirar ${item.name} da lista`}
        color={theme.colors.textSubtle}
        size={20}
        onPress={() => handleRemove(item)}
      />
    </View>
  );

  const pending = items?.filter((item) => !item.checked) ?? [];
  const done = items?.filter((item) => item.checked) ?? [];

  return (
    <Screen
      insideTabs
      header={
        <AppHeader
          title="Lista de compras"
          subtitle="O que precisas de comprar"
          actions={
            items && items.length > 0 ? (
              <IconButton icon="trash-outline" label="Limpar lista" onPress={handleClearAll} />
            ) : null
          }
        />
      }
    >
      <Card>
        <TextField
          label="Produto"
          placeholder="Ex.: Arroz, óleo, leite"
          value={name}
          onChangeText={(text) => {
            setName(text);
            if (nameError) setNameError(null);
          }}
          error={nameError}
          autoCapitalize="sentences"
          returnKeyType="done"
          onSubmitEditing={handleAdd}
        />

        {visibleSuggestions.length > 0 ? (
          <View style={styles.suggestions}>
            <Text style={styles.caption}>Compras muitas vezes</Text>
            <View style={styles.chips}>
              {visibleSuggestions.map((suggestion) => (
                <Chip
                  key={suggestion.name}
                  label={suggestion.name}
                  icon="time-outline"
                  onPress={() => {
                    setName(suggestion.name);
                    setNameError(null);
                  }}
                />
              ))}
            </View>
          </View>
        ) : null}

        <View style={styles.formRow}>
          <View style={styles.quantityBlock}>
            <Text style={styles.fieldLabel}>Quantidade</Text>
            <View style={styles.stepper}>
              <IconButton
                icon="remove"
                label="Menos um"
                variant="tinted"
                disabled={quantity <= 1}
                onPress={() => setQuantity((q) => Math.max(1, q - 1))}
              />
              <Text style={styles.quantityValue} accessibilityLiveRegion="polite">
                {quantity}
              </Text>
              <IconButton icon="add" label="Mais um" variant="tinted" onPress={() => setQuantity((q) => q + 1)} />
            </View>
          </View>
          <TextField
            label="Preço esperado"
            placeholder="Opcional"
            variant="money"
            value={expectedPrice}
            onChangeText={setExpectedPrice}
            containerStyle={styles.priceField}
          />
        </View>

        <Button title="Adicionar" icon="add" onPress={handleAdd} loading={adding} />
      </Card>

      {items === null ? (
        <SkeletonList rows={3} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="list-outline"
          title="A tua lista está vazia"
          message="Escreve acima o que precisas de comprar. Quando estiveres na loja, toca em cada produto para o marcar."
        />
      ) : (
        <>
          {totals.totalItems > 0 ? (
            <Card style={styles.totalCard}>
              <Text style={styles.caption}>Total estimado</Text>
              <Money value={totals.total} size="money" tone="primary" />
              <Text style={styles.caption}>
                {totals.itemsWithPrice} de {plural(totals.totalItems, 'produto', 'produtos')} com preço · média do que
                pagaste nos últimos 30 dias
              </Text>
            </Card>
          ) : null}

          {pending.length > 0 ? (
            <>
              <SectionHeader title={`Por comprar (${pending.length})`} />
              <Card padding="none">{pending.map(renderRow)}</Card>
            </>
          ) : (
            <Card>
              <View style={styles.infoRow}>
                <Ionicons name="checkmark-done" size={20} color={theme.colors.success} />
                <Text style={styles.allDone}>Já tens tudo no carrinho</Text>
              </View>
            </Card>
          )}

          {done.length > 0 ? (
            <>
              <SectionHeader
                title={`Já no carrinho (${done.length})`}
                action={{ label: 'Limpar', onPress: () => handleClearChecked(done.length) }}
              />
              <Card padding="none">{done.map(renderRow)}</Card>
            </>
          ) : null}
        </>
      )}

      <Sheet
        visible={storeOptions.length > 0}
        onClose={closeStoreSheet}
        title="Onde vais comprar?"
        subtitle={`${pendingName} · escolhe para ver o preço de lá`}
      >
        <View style={styles.storeList}>
          {storeOptions.map((store, index) => (
            <ListItem
              key={`${store.store}-${index}`}
              icon="storefront-outline"
              title={store.store}
              subtitle={`Última compra ${daysAgoText(store.daysAgo)} · ${plural(store.purchaseCount, 'vez', 'vezes')}`}
              trailing={
                <>
                  <Money value={store.price} size="bodyStrong" tone={index === 0 ? 'success' : 'default'} />
                  {index === 0 && storeOptions.length > 1 ? <Badge label="Mais barato" tone="success" /> : null}
                </>
              }
              chevron={false}
              divider={index < storeOptions.length - 1}
              onPress={() => handleSelectStore(store)}
              style={styles.storeRow}
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    caption: { ...t.type.caption, color: t.colors.textMuted },
    fieldLabel: { ...t.type.caption, fontSize: 15, fontWeight: '600', color: t.colors.text },
    suggestions: { gap: t.space.xs },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs },
    formRow: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm },
    quantityBlock: { gap: 6 },
    stepper: {
      minHeight: t.size.input,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.xxs,
    },
    quantityValue: {
      ...t.type.subtitle,
      minWidth: 36,
      textAlign: 'center',
      color: t.colors.text,
      fontVariant: ['tabular-nums'],
    },
    priceField: { flex: 1 },
    totalCard: { alignItems: 'center', gap: t.space.xxs },
    row: { flexDirection: 'row', alignItems: 'center', paddingRight: t.space.xs },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.divider },
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 56,
      paddingVertical: t.space.xs,
      paddingLeft: t.space.xs,
      gap: t.space.xxs,
    },
    pressed: { backgroundColor: t.colors.surfacePressed },
    check: { width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' },
    rowTexts: { flex: 1, gap: 2 },
    itemName: { ...t.type.body, color: t.colors.text },
    itemNameChecked: { color: t.colors.textSubtle, textDecorationLine: 'line-through' },
    quantity: { ...t.type.body, color: t.colors.textMuted },
    infoRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.space.xxs },
    infoText: { ...t.type.footnote, color: t.colors.textMuted, flexShrink: 1 },
    dangerText: { color: t.colors.danger },
    successText: { color: t.colors.success },
    allDone: { ...t.type.bodyStrong, color: t.colors.text },
    storeList: { marginHorizontal: -t.space.lg },
    storeRow: { paddingHorizontal: t.space.lg, backgroundColor: 'transparent' },
  });
