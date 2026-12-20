import Ionicons from '@expo/vector-icons/Ionicons';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ImageViewer,
  Money,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  TextField,
  VoiceButton,
  VoiceStatus,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { useVoiceInput } from '@/hooks/use-voice-input';
import { CartsStorage, type Cart, type CartItem } from '@/utils/carts-storage';
import { formatShortDate } from '@/utils/date';
import { requireEditAccess } from '@/utils/paywall';
import { extractPrice, formatKz, parsePrice, parseSpokenItem, priceToInput } from '@/utils/price';
import { addProductRoute, checkCartRoute, ROUTES } from '@/utils/routes';
import { getSupermarketLogo } from '@/utils/supermarkets';
import { showToast } from '@/utils/toast';

const QUICK_PRICES = [100, 200, 300, 500, 1000, 1500, 2000, 2500, 3000, 5000];
/** Tempo para "Desfazer" antes de apagar de vez a foto de um produto removido. */
const UNDO_MS = 6000;

const totalOf = (items: CartItem[]) => items.reduce((sum, item) => sum + item.price * item.quantity, 0);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

interface EditDraft {
  item: CartItem;
  name: string;
  price: string;
  quantity: number;
  nameError: string | null;
}

export default function CartScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ id: string }>();
  const cartId = String(params.id);

  // undefined = a carregar; null = não existe
  const [cart, setCart] = useState<Cart | null | undefined>(undefined);
  const items = cart?.items ?? [];

  // Adição rápida
  const [quickName, setQuickName] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickField, setQuickField] = useState<'name' | 'price'>('name');
  const [quickError, setQuickError] = useState<string | null>(null);

  const [editing, setEditing] = useState<EditDraft | null>(null);
  const [pricing, setPricing] = useState<CartItem | null>(null);
  const [priceInput, setPriceInput] = useState('');
  const [priceError, setPriceError] = useState<string | null>(null);
  const [viewImage, setViewImage] = useState<string | null>(null);

  const pendingPhotoDeletes = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const load = useCallback(async () => {
    try {
      setCart(await CartsStorage.getCartById(cartId));
    } catch (error) {
      console.error('Erro ao carregar carrinho:', error);
      setCart(null);
    }
  }, [cartId]);

  // Recarrega ao voltar do ecrã de adicionar produto
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Ao sair do ecrã, as fotos de produtos removidos (sem "Desfazer") são apagadas logo
  useEffect(() => {
    const pending = pendingPhotoDeletes.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const persist = async (nextItems: CartItem[]) => {
    if (!cart) return;
    const next: Cart = { ...cart, items: nextItems, total: totalOf(nextItems) };
    setCart(next);
    try {
      await CartsStorage.updateCart(next);
    } catch (error) {
      console.error('Erro ao guardar carrinho:', error);
      showToast('Não foi possível guardar a alteração.', { tone: 'danger' });
    }
  };

  // ── Voz ──────────────────────────────────────────────────────────────────
  // No nome aceita a frase toda ("arroz dois mil"); no preço só o valor
  const quickVoice = useVoiceInput((text) => {
    if (quickField === 'price') {
      const price = extractPrice(text);
      if (price) setQuickPrice(price);
      return;
    }
    const spoken = parseSpokenItem(text);
    if (spoken.name) setQuickName(spoken.name);
    if (spoken.price) setQuickPrice(spoken.price);
    setQuickError(null);
  });
  const priceVoice = useVoiceInput((text) => {
    const price = extractPrice(text);
    if (price) {
      setPriceInput(price);
      setPriceError(null);
    }
  });

  // ── Acções ────────────────────────────────────────────────────────────────
  const quickAdd = async () => {
    const name = quickName.trim();
    if (!name) {
      setQuickError('Escreve ou diz o nome do produto.');
      return;
    }
    if (!(await requireEditAccess())) return;
    const product: CartItem = { id: Date.now().toString(), name, price: parsePrice(quickPrice) || 0, quantity: 1 };
    await persist([...items, product]);
    setQuickName('');
    setQuickPrice('');
    setQuickField('name');
    showToast(`${name} adicionado`, { tone: 'success' });
  };

  const changeQuantity = async (item: CartItem, delta: number) => {
    const quantity = item.quantity + delta;
    if (quantity < 1) return;
    if (!(await requireEditAccess())) return;
    await persist(items.map((it) => (it.id === item.id ? { ...it, quantity } : it)));
  };

  const openEdit = async (item: CartItem) => {
    if (!(await requireEditAccess())) return;
    setEditing({ item, name: item.name, price: priceToInput(item.price), quantity: item.quantity, nameError: null });
  };

  const saveEdit = async () => {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) {
      setEditing({ ...editing, nameError: 'O nome não pode ficar vazio.' });
      return;
    }
    const updated: CartItem = {
      ...editing.item,
      name,
      price: parsePrice(editing.price) || 0,
      quantity: Math.max(1, editing.quantity),
    };
    await persist(items.map((it) => (it.id === updated.id ? updated : it)));
    setEditing(null);
    showToast('Produto actualizado', { tone: 'success' });
  };

  const removeItem = async (item: CartItem) => {
    if (!(await requireEditAccess())) return;
    setEditing(null);
    const index = items.findIndex((it) => it.id === item.id);
    const remaining = items.filter((it) => it.id !== item.id);
    await persist(remaining);

    // A foto só é apagada se a pessoa não desfizer
    if (Platform.OS !== 'web' && item.imageUri) {
      const uri = item.imageUri;
      pendingPhotoDeletes.current.set(
        item.id,
        setTimeout(() => {
          pendingPhotoDeletes.current.delete(item.id);
          try {
            const photo = new File(uri);
            if (photo.exists) photo.delete();
          } catch (error) {
            console.warn('Erro ao apagar foto:', error);
          }
        }, UNDO_MS),
      );
    }

    showToast(`${item.name} removido`, {
      duration: UNDO_MS - 500,
      action: {
        label: 'Desfazer',
        onPress: async () => {
          const timer = pendingPhotoDeletes.current.get(item.id);
          if (timer) clearTimeout(timer);
          pendingPhotoDeletes.current.delete(item.id);
          const current = (await CartsStorage.getCartById(cartId))?.items ?? remaining;
          const restored = [...current];
          restored.splice(Math.min(index, restored.length), 0, item);
          await persist(restored);
        },
      },
    });
  };

  const openPricing = async (item: CartItem) => {
    if (!(await requireEditAccess())) return;
    setPricing(item);
    setPriceInput('');
    setPriceError(null);
  };

  const savePrice = async () => {
    if (!pricing) return;
    const value = parsePrice(priceInput);
    if (!(value > 0)) {
      setPriceError('Escreve um preço maior que zero.');
      return;
    }
    await persist(items.map((it) => (it.id === pricing.id ? { ...it, price: value } : it)));
    setPricing(null);
  };

  const addWithDetails = async () => {
    if (!(await requireEditAccess())) return;
    router.push(addProductRoute(cartId));
  };

  // ── Estados especiais ────────────────────────────────────────────────────
  if (cart === undefined) {
    return (
      <Screen header={<AppHeader title="Carrinho" back backFallback={ROUTES.home} />}>
        <SkeletonList rows={4} />
      </Screen>
    );
  }
  if (cart === null) {
    return (
      <Screen header={<AppHeader title="Carrinho" back backFallback={ROUTES.home} />}>
        <EmptyState
          icon="cart-outline"
          title="Carrinho não encontrado"
          message="Pode ter sido apagado. Os teus carrinhos estão no Início."
          action={{ label: 'Ir para o Início', icon: 'home-outline', onPress: () => router.replace(ROUTES.home) }}
        />
      </Screen>
    );
  }

  const total = totalOf(items);
  const withoutPrice = items.filter((item) => item.price === 0).length;
  const visibleItems = [...items].reverse(); // o último adicionado aparece primeiro

  const listHeader = (
    <View style={styles.headerContent}>
      {/* Adição rápida: o mais usado no supermercado, sempre à mão */}
      <Card>
        <TextField
          placeholder="Produto (ex.: Arroz)"
          accessibilityLabel="Nome do produto"
          value={quickName}
          onChangeText={(text) => {
            setQuickName(text);
            setQuickError(null);
          }}
          onFocus={() => setQuickField('name')}
          error={quickError}
          autoCapitalize="sentences"
          returnKeyType="next"
          accessory={
            <VoiceButton voice={quickVoice} label={quickField === 'price' ? 'preço' : 'nome e preço'} size={44} />
          }
        />
        <View style={styles.quickRow}>
          <TextField
            placeholder="Preço (opcional)"
            accessibilityLabel="Preço"
            variant="money"
            value={quickPrice}
            onChangeText={setQuickPrice}
            onFocus={() => setQuickField('price')}
            returnKeyType="done"
            onSubmitEditing={quickAdd}
            containerStyle={styles.flex}
          />
          <Button title="Adicionar" icon="add" block={false} onPress={quickAdd} style={styles.quickButton} />
        </View>
        <VoiceStatus voice={quickVoice} />
        <Button
          title="Adicionar com foto ou quantidade"
          icon="camera-outline"
          variant="ghost"
          size="small"
          onPress={addWithDetails}
        />
      </Card>

      {cart.dailyBudget ? <DailyBudget total={total} budget={cart.dailyBudget} /> : null}

      {withoutPrice > 0 ? (
        <View style={styles.notice} accessibilityLiveRegion="polite">
          <Ionicons name="pricetag-outline" size={20} color={theme.colors.warning} />
          <Text style={styles.noticeText}>
            {plural(withoutPrice, 'produto está', 'produtos estão')} sem preço. Toca em «Definir preço» quando o
            souberes.
          </Text>
        </View>
      ) : null}

      {items.length ? <SectionHeader title={`Produtos (${items.length})`} /> : null}
    </View>
  );

  return (
    <Screen
      scroll={false}
      padded={false}
      header={
        <AppHeader
          title={cart.supermarket}
          subtitle={`${formatShortDate(cart.date)} · ${plural(items.length, 'produto', 'produtos')}`}
          back
          backFallback={ROUTES.home}
          actions={
            <View style={styles.headerLogo}>
              <Image source={getSupermarketLogo(cart.supermarket)} style={styles.logo} contentFit="contain" />
            </View>
          }
        />
      }
      footer={
        <View style={styles.footerRow}>
          <View style={styles.flex}>
            <Text style={styles.totalLabel}>Total</Text>
            <Money value={total} size="title" />
          </View>
          <Button
            title="Terminar e conferir"
            icon="checkmark-done"
            block={false}
            disabled={!items.length}
            onPress={() => router.push(checkCartRoute(cartId))}
          />
        </View>
      }
    >
      <FlatList
        data={visibleItems}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={listHeader}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          <ProductRow
            item={item}
            onEdit={() => openEdit(item)}
            onSetPrice={() => openPricing(item)}
            onQuantity={(delta) => changeQuantity(item, delta)}
            onViewImage={() => item.imageUri && setViewImage(item.imageUri)}
          />
        )}
        ListEmptyComponent={
          <EmptyState
            icon="basket-outline"
            title="O carrinho está vazio"
            message="Escreve o nome do produto em cima, ou toca no microfone e diz, por exemplo, «arroz dois mil»."
          />
        }
      />

      {/* Editar produto */}
      <Sheet
        visible={!!editing}
        onClose={() => setEditing(null)}
        title="Editar produto"
        footer={
          <>
            <Button title="Guardar" icon="checkmark" onPress={saveEdit} />
            <Button
              title="Remover do carrinho"
              icon="trash-outline"
              variant="dangerGhost"
              onPress={() => editing && removeItem(editing.item)}
            />
          </>
        }
      >
        {editing ? (
          <View style={styles.sheetBody}>
            <TextField
              label="Nome"
              value={editing.name}
              onChangeText={(name) => setEditing({ ...editing, name, nameError: null })}
              error={editing.nameError}
              autoCapitalize="sentences"
            />
            <TextField
              label="Preço por unidade"
              placeholder="Opcional"
              variant="money"
              value={editing.price}
              onChangeText={(price) => setEditing({ ...editing, price })}
            />
            <View style={styles.quantityField}>
              <Text style={styles.fieldLabel}>Quantidade</Text>
              <Stepper value={editing.quantity} onChange={(quantity) => setEditing({ ...editing, quantity })} large />
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* Definir preço de um produto sem preço */}
      <Sheet
        visible={!!pricing}
        onClose={() => setPricing(null)}
        title="Definir preço"
        subtitle={pricing?.name}
        footer={<Button title="Guardar preço" icon="checkmark" onPress={savePrice} />}
      >
        <View style={styles.sheetBody}>
          <TextField
            label="Preço por unidade"
            placeholder="Ex.: 1 500"
            variant="money"
            value={priceInput}
            onChangeText={(text) => {
              setPriceInput(text);
              setPriceError(null);
            }}
            error={priceError}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={savePrice}
            accessory={<VoiceButton voice={priceVoice} label="preço" size={44} />}
          />
          <VoiceStatus voice={priceVoice} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.chips}
          >
            {QUICK_PRICES.map((value) => (
              <Chip
                key={value}
                label={formatKz(value)}
                selected={parsePrice(priceInput) === value}
                onPress={() => {
                  setPriceInput(String(value));
                  setPriceError(null);
                }}
              />
            ))}
          </ScrollView>
        </View>
      </Sheet>

      <ImageViewer uri={viewImage} onClose={() => setViewImage(null)} />
    </Screen>
  );
}

function ProductRow({
  item,
  onEdit,
  onSetPrice,
  onQuantity,
  onViewImage,
}: {
  item: CartItem;
  onEdit: () => void;
  onSetPrice: () => void;
  onQuantity: (delta: number) => void;
  onViewImage: () => void;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const noPrice = item.price === 0;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onEdit}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${noPrice ? 'sem preço' : `${item.quantity} × ${formatKz(item.price)}`}. Editar`}
        style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
      >
        {item.imageUri ? (
          <Pressable
            onPress={onViewImage}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Ver foto de ${item.name}`}
          >
            <Image source={{ uri: item.imageUri }} style={styles.thumb} contentFit="cover" />
          </Pressable>
        ) : null}
        <View style={styles.rowTexts}>
          <Text style={styles.rowName} numberOfLines={2}>
            {item.name}
          </Text>
          {noPrice ? (
            <Pressable
              onPress={onSetPrice}
              accessibilityRole="button"
              accessibilityLabel={`Definir preço de ${item.name}`}
              style={({ pressed }) => [styles.setPrice, pressed && styles.pressed]}
            >
              <Ionicons name="pricetag-outline" size={16} color={theme.colors.warning} />
              <Text style={styles.setPriceText}>Definir preço</Text>
            </Pressable>
          ) : (
            <Text style={styles.rowMeta}>
              {item.quantity} × {formatKz(item.price)}
            </Text>
          )}
        </View>
        {!noPrice ? <Money value={item.price * item.quantity} size="bodyStrong" /> : null}
      </Pressable>
      <Stepper value={item.quantity} onChange={(next) => onQuantity(next - item.quantity)} />
    </View>
  );
}

/** − quantidade + (botões de 44 px). */
function Stepper({
  value,
  onChange,
  large = false,
}: {
  value: number;
  onChange: (value: number) => void;
  large?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.stepper, large && styles.stepperLarge]}>
      <IconButton
        icon="remove"
        label="Menos um"
        variant="tinted"
        size={20}
        disabled={value <= 1}
        onPress={() => onChange(value - 1)}
      />
      <Text style={[styles.stepperValue, large && styles.stepperValueLarge]} accessibilityLabel={`Quantidade ${value}`}>
        {value}
      </Text>
      <IconButton icon="add" label="Mais um" variant="tinted" size={20} onPress={() => onChange(value + 1)} />
    </View>
  );
}

/** Orçamento de hoje (definido ao criar o carrinho). */
function DailyBudget({ total, budget }: { total: number; budget: number }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const ratio = total / budget;
  const color = ratio > 1 ? theme.colors.danger : ratio >= 0.8 ? theme.colors.warning : theme.colors.success;
  const message =
    total > budget
      ? `Passaste o orçamento em ${formatKz(total - budget)}`
      : `Ainda podes gastar ${formatKz(budget - total)}`;

  return (
    <Card accessibilityLabel={`Orçamento de hoje: ${formatKz(total)} de ${formatKz(budget)}. ${message}`}>
      <View style={styles.budgetTop}>
        <Text style={styles.fieldLabel}>Orçamento de hoje</Text>
        <Text style={styles.budgetOf}>
          {formatKz(total)} de {formatKz(budget)}
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(100, ratio * 100)}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.budgetMessage, ratio >= 0.8 && { color }]}>{message}</Text>
    </Card>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    flex: { flex: 1 },
    list: { padding: t.space.md, paddingBottom: t.space.xl, flexGrow: 1 },
    headerContent: { gap: t.space.md, marginBottom: t.space.xs },
    separator: { height: t.space.xs },
    quickRow: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.xs },
    quickButton: { minHeight: t.size.input },
    headerLogo: {
      width: 44,
      height: 44,
      borderRadius: t.radius.sm,
      backgroundColor: '#FFFFFF',
      padding: 4,
      marginRight: t.space.xs,
    },
    logo: { width: '100%', height: '100%' },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.md,
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.warningSoft,
    },
    noticeText: { ...t.type.footnote, flex: 1, color: t.colors.text },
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
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.sm,
      minHeight: 64,
    },
    pressed: { backgroundColor: t.colors.surfacePressed },
    thumb: { width: 48, height: 48, borderRadius: t.radius.sm, backgroundColor: t.colors.surfaceMuted },
    rowTexts: { flex: 1, gap: 2 },
    rowName: { ...t.type.body, color: t.colors.text },
    rowMeta: { ...t.type.footnote, color: t.colors.textMuted, fontVariant: ['tabular-nums'] },
    setPrice: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 32,
      paddingHorizontal: t.space.xs,
      marginTop: 2,
      borderRadius: t.radius.pill,
      backgroundColor: t.colors.warningSoft,
    },
    setPriceText: { ...t.type.caption, fontWeight: '700', color: t.colors.warning },
    stepper: { flexDirection: 'row', alignItems: 'center' },
    stepperLarge: { gap: t.space.xs },
    stepperValue: { ...t.type.bodyStrong, minWidth: 24, textAlign: 'center', color: t.colors.text },
    stepperValueLarge: { ...t.type.subtitle, minWidth: 40 },
    footerRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
    totalLabel: { ...t.type.caption, color: t.colors.textMuted },
    sheetBody: { gap: t.space.md, paddingBottom: t.space.xs },
    quantityField: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    fieldLabel: { ...t.type.footnote, fontWeight: '600', color: t.colors.text },
    chips: { gap: t.space.xs, paddingVertical: 2 },
    budgetTop: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 4,
    },
    budgetOf: { ...t.type.footnote, color: t.colors.textMuted, fontVariant: ['tabular-nums'] },
    track: { height: 8, borderRadius: 4, backgroundColor: t.colors.surfaceMuted, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 4 },
    budgetMessage: { ...t.type.footnote, color: t.colors.textMuted },
  });
