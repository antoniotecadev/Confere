import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  AppHeader,
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  SwipeToDelete,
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
import { SmartMode, type SmartModeHandle } from '@/components/smart-mode/SmartMode';
import type { Theme } from '@/constants/theme';
import { newItemId, totalOf, UNDO_MS, useCartActions } from '@/hooks/use-cart-actions';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { useVoiceInput } from '@/hooks/use-voice-input';
import { useAccess } from '@/hooks/use-access';
import type { CartItem } from '@/utils/carts-storage';
import { trustedNow } from '@/utils/clock';
import { formatShortDate, formatTime } from '@/utils/date';
import { isPurchaseClosed, purchaseClosesAt, requireCartEdit, requireNewPurchase } from '@/utils/purchase';
import { extractPrice, formatKz, parsePrice, parseSpokenItem, priceToInput } from '@/utils/price';
import { addProductRoute, checkCartRoute, ROUTES } from '@/utils/routes';
import { getSupermarketLogo } from '@/utils/supermarkets';
import { showToast } from '@/utils/toast';

const QUICK_PRICES = [100, 200, 300, 500, 1000, 1500, 2000, 2500, 3000, 5000];
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "hoje às 18:40", "ontem às 09:05", "18 dez às 20:00". */
function closedLabel(at: number | null): string {
  if (!at) return 'há mais de um dia';
  const day = formatShortDate(at);
  return `${day === 'Hoje' || day === 'Ontem' ? day.toLowerCase() : `a ${day}`} às ${formatTime(at)}`;
}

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
  // Telemóveis de ecrã estreito (≤ 360 px): textos e valores mais compactos
  const narrow = useWindowDimensions().width <= 360;
  const params = useLocalSearchParams<{ id: string }>();
  const cartId = String(params.id);

  const cartActions = useCartActions(cartId);
  const { cart, persist, removeItem: removeFromCart, restoreItem } = cartActions;
  const smartRef = useRef<SmartModeHandle>(null);
  const items = cart?.items ?? [];
  const access = useAccess();
  // "Agora" é estado (não uma chamada escondida): o React Compiler guarda os valores calculados
  // enquanto as entradas não mudam, e a compra tem de fechar às 24 h mesmo com o ecrã aberto.
  const [now, setNow] = useState(trustedNow);
  const closed = cart ? isPurchaseClosed(cart, access, Math.max(now, trustedNow())) : false;
  const suspended = !!access?.suspended;
  const locked = closed || suspended;
  const closesAt = cart ? purchaseClosesAt(cart) : null;
  useEffect(() => {
    if (!closesAt || closed || access?.mode === 'unlimited') return;
    const wait = closesAt - trustedNow();
    if (wait > 2 ** 31 - 1) return;
    const timer = setTimeout(() => setNow(trustedNow()), Math.max(0, wait) + 500);
    return () => clearTimeout(timer);
  }, [closesAt, closed, access?.mode]);
  const requireEditAccess = () => requireCartEdit(cart);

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
  const listRef = useRef<FlatList<CartItem>>(null);
  // O microfone do rodapé faz o mesmo que o do campo; sobe a lista para se verem os campos a encher
  const footerVoice = {
    ...quickVoice,
    toggle: () => {
      if (!quickVoice.listening) listRef.current?.scrollToOffset({ offset: 0, animated: true });
      quickVoice.toggle();
    },
  };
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
    const product: CartItem = { id: newItemId(), name, price: parsePrice(quickPrice) || 0, quantity: 1 };
    const saved = await persist([...items, product]);
    if (saved === 'blocked') return;
    setQuickName('');
    setQuickPrice('');
    setQuickField('name');
    // Ao começar a compra já aparece o aviso do saldo
    if (saved === 'ok') showToast(`${name} adicionado`, { tone: 'success' });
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

  const removeItem = async (item: CartItem): Promise<boolean> => {
    if (!(await requireEditAccess())) return false;
    setEditing(null);
    // A foto só é apagada se a pessoa não desfizer
    const index = await removeFromCart(item);
    showToast(`${item.name} removido`, {
      duration: UNDO_MS - 500,
      action: { label: 'Desfazer', onPress: () => void restoreItem(item, index) },
    });
    return true;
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

  // Abre tudo no mesmo toque (o iPhone só liga microfone, som e voz com um gesto)
  const openSmartMode = () => {
    const editable =
      !!cart && !locked && (access?.mode === 'unlimited' || items.length > 0 || cart.chargedAt !== undefined || !!access?.canStart);
    if (editable) {
      smartRef.current?.open();
      return;
    }
    void requireEditAccess().then((ok) => ok && smartRef.current?.open());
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
      {suspended ? (
        <View style={styles.closedNotice}>
          <Ionicons name="ban-outline" size={22} color={theme.colors.danger} />
          <View style={styles.flex}>
            <Text style={styles.closedTitle}>Conta suspensa</Text>
            <Text style={styles.noticeText}>
              {access?.suspended?.reason ? `Motivo: ${access.suspended.reason}. ` : ''}Podes ver este carrinho, mas não
              editá-lo.
            </Text>
          </View>
        </View>
      ) : closed ? (
        <View style={styles.closedNotice}>
          <Ionicons name="lock-closed-outline" size={22} color={theme.colors.primary} />
          <View style={styles.flex}>
            <Text style={styles.closedTitle}>Compra fechada</Text>
            <Text style={styles.noticeText}>
              Fechou {closedLabel(purchaseClosesAt(cart))}, 24 horas depois do 1.º produto. Fica no histórico: podes
              ver, conferir e partilhar.
            </Text>
            <Button
              title="Nova compra"
              icon="add"
              size="small"
              block={false}
              onPress={() => void requireNewPurchase().then((ok) => ok && router.push(ROUTES.newCart))}
              style={styles.closedButton}
            />
          </View>
        </View>
      ) : null}

      {!locked && quickVoice.available ? <SmartModeButton onPress={openSmartMode} /> : null}

      {/* Adição rápida: o mais usado no supermercado, sempre à mão */}
      {!locked ? (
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
            placeholder="Preço"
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
          title={narrow ? 'Com foto ou quantidade' : 'Adicionar com foto ou quantidade'}
          icon="camera-outline"
          variant="ghost"
          size="small"
          onPress={addWithDetails}
        />
      </Card>
      ) : null}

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
            <Money value={total} size={narrow ? 'subtitle' : 'title'} />
          </View>
          <VoiceButton voice={footerVoice} label={quickField === 'price' ? 'preço' : 'nome e preço'} size={48} />
          <IconButton
            icon="checkmark-done"
            label="Terminar e conferir"
            variant="filled"
            size={26}
            disabled={!items.length}
            onPress={() => router.push(checkCartRoute(cartId))}
            style={styles.checkButton}
          />
        </View>
      }
    >
      <FlatList
        ref={listRef}
        data={visibleItems}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={listHeader}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        renderItem={({ item }) => (
          // Atalho: arrastar para a esquerda apaga (com "Desfazer"); apagar no editor continua igual
          <SwipeToDelete label={item.name} onDelete={() => removeItem(item)}>
            <ProductRow
              item={item}
              onEdit={() => openEdit(item)}
              onSetPrice={() => openPricing(item)}
              onQuantity={(delta) => changeQuantity(item, delta)}
              onViewImage={() => item.imageUri && setViewImage(item.imageUri)}
            />
          </SwipeToDelete>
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

      <SmartMode
        ref={smartRef}
        actions={cartActions}
        budget={cart.dailyBudget || undefined}
        onCheck={() => router.push(checkCartRoute(cartId))}
      />
    </Screen>
  );
}

/** Entrada do modo inteligente: registar por voz, sem tocar em campos. */
function SmartModeButton({ onPress }: { onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Modo inteligente. Fala e eu registo os produtos."
      style={({ pressed }) => [styles.smartButton, pressed && styles.smartPressed]}
      testID="smart-mode-button"
    >
      <LinearGradient
        colors={['#0EA5E9', '#2563EB', '#4F46E5']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.smartIcon}>
        <Ionicons name="sparkles" size={24} color="#FFFFFF" />
      </View>
      <View style={styles.flex}>
        <Text style={styles.smartTitle}>Modo inteligente</Text>
        <Text style={styles.smartSubtitle}>Fala e eu registo</Text>
      </View>
      <View style={styles.smartMic}>
        <Ionicons name="mic" size={22} color="#1D4ED8" />
      </View>
    </Pressable>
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
    flex: { flex: 1, minWidth: 0 },
    list: { padding: t.space.md, paddingBottom: t.space.xl, flexGrow: 1 },
    headerContent: { gap: t.space.md, marginBottom: t.space.xs },
    separator: { height: t.space.xs },
    quickRow: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.xs },
    quickButton: { minHeight: t.size.input, flexShrink: 0 },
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
    closedNotice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.space.sm,
      padding: t.space.md,
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.primarySoft,
    },
    closedTitle: { ...t.type.bodyStrong, color: t.colors.text, marginBottom: 2 },
    closedButton: { alignSelf: 'flex-start', marginTop: t.space.sm },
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
    checkButton: { width: 48, height: 48, borderRadius: 24 },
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
    smartButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      minHeight: 72,
      paddingHorizontal: t.space.md,
      paddingVertical: t.space.sm,
      borderRadius: t.radius.xl,
      overflow: 'hidden',
      boxShadow: '0px 6px 18px rgba(37, 99, 235, 0.35)',
    },
    smartPressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
    smartIcon: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255, 255, 255, 0.18)',
    },
    smartTitle: { ...t.type.bodyStrong, color: '#FFFFFF' },
    smartSubtitle: { ...t.type.caption, color: 'rgba(255, 255, 255, 0.88)' },
    smartMic: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: '#FFFFFF',
    },
  });
