import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOut, LinearTransition, useReducedMotion } from 'react-native-reanimated';

import type { CartItem } from '@/utils/carts-storage';
import { formatKz } from '@/utils/price';

import { SMART } from './palette';

interface SmartItemListProps {
  items: CartItem[];
  /** Produto acabado de adicionar ou alterar: brilha por instantes. */
  highlightId: string | null;
  editing: boolean;
  onQuantity: (item: CartItem, delta: number) => void;
  onRemove: (item: CartItem) => void;
}

/**
 * A lista em ecrã inteiro. Cada linha tem um número grande ("tira o 3"),
 * entra com animação e a lista desce sozinha até ao último produto.
 */
export function SmartItemList({ items, highlightId, editing, onQuantity, onRemove }: SmartItemListProps) {
  const listRef = useRef<FlatList<CartItem>>(null);
  const reduceMotion = useReducedMotion();
  const count = items.length;
  const previousCount = useRef(count);

  useEffect(() => {
    if (count > previousCount.current) {
      const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: !reduceMotion }), 60);
      previousCount.current = count;
      return () => clearTimeout(timer);
    }
    previousCount.current = count;
  }, [count, reduceMotion]);

  // Ao alterar um produto lá em cima, a lista mostra-o
  useEffect(() => {
    if (!highlightId) return;
    const index = items.findIndex((item) => item.id === highlightId);
    if (index >= 0 && index < items.length - 1) {
      listRef.current?.scrollToIndex({ index, animated: !reduceMotion, viewPosition: 0.5 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [highlightId]);

  return (
    <FlatList
      ref={listRef}
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      onScrollToIndexFailed={() => listRef.current?.scrollToEnd({ animated: false })}
      renderItem={({ item, index }) => (
        <Animated.View
          entering={reduceMotion ? undefined : FadeInDown.duration(320)}
          exiting={reduceMotion ? undefined : FadeOut.duration(200)}
          layout={reduceMotion ? undefined : LinearTransition.duration(220)}
        >
          <SmartRow
            item={item}
            number={index + 1}
            highlighted={item.id === highlightId}
            editing={editing}
            onQuantity={(delta) => onQuantity(item, delta)}
            onRemove={() => onRemove(item)}
          />
        </Animated.View>
      )}
    />
  );
}

function SmartRow({
  item,
  number,
  highlighted,
  editing,
  onQuantity,
  onRemove,
}: {
  item: CartItem;
  number: number;
  highlighted: boolean;
  editing: boolean;
  onQuantity: (delta: number) => void;
  onRemove: () => void;
}) {
  const noPrice = item.price === 0;
  const label = `${number}. ${item.name}, ${item.quantity} ${item.quantity === 1 ? 'unidade' : 'unidades'}, ${
    noPrice ? 'sem preço' : formatKz(item.price * item.quantity)
  }`;

  return (
    <View style={[styles.row, highlighted && styles.rowHighlight]} accessible={!editing} accessibilityLabel={label}>
      <Text style={styles.number}>{number}</Text>
      <View style={styles.texts}>
        <Text style={styles.name} numberOfLines={2}>
          {item.name}
        </Text>
        {noPrice ? (
          <View style={styles.noPrice}>
            <Ionicons name="pricetag-outline" size={13} color={SMART.warning} />
            <Text style={styles.noPriceText}>sem preço · diz «custa 500»</Text>
          </View>
        ) : item.quantity > 1 ? (
          <Text style={styles.meta}>
            {item.quantity} × {formatKz(item.price)}
          </Text>
        ) : null}
      </View>
      {editing ? (
        <View style={styles.editRow}>
          <RoundButton icon="remove" label={`Menos um ${item.name}`} disabled={item.quantity <= 1} onPress={() => onQuantity(-1)} />
          <Text style={styles.qty}>{item.quantity}</Text>
          <RoundButton icon="add" label={`Mais um ${item.name}`} onPress={() => onQuantity(1)} />
          <RoundButton icon="close" label={`Tirar ${item.name}`} danger onPress={onRemove} />
        </View>
      ) : (
        <View style={styles.right}>
          {item.quantity > 1 && noPrice ? <Text style={styles.qtyBadge}>×{item.quantity}</Text> : null}
          {!noPrice ? <Text style={styles.price}>{formatKz(item.price * item.quantity)}</Text> : null}
        </View>
      )}
    </View>
  );
}

function RoundButton({
  icon,
  label,
  onPress,
  disabled,
  danger,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        styles.round,
        danger && styles.roundDanger,
        pressed && styles.roundPressed,
        disabled && styles.disabled,
      ]}
    >
      <Ionicons name={icon} size={20} color={danger ? SMART.danger : SMART.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, gap: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: SMART.card,
    borderWidth: 1,
    borderColor: SMART.cardBorder,
  },
  rowHighlight: { backgroundColor: SMART.highlight, borderColor: SMART.accent },
  number: {
    width: 34,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: '800',
    color: SMART.textFaint,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  texts: { flex: 1, gap: 2 },
  name: { fontSize: 18, lineHeight: 24, fontWeight: '600', color: SMART.text },
  meta: { fontSize: 14, lineHeight: 18, color: SMART.textMuted, fontVariant: ['tabular-nums'] },
  noPrice: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  noPriceText: { fontSize: 13, lineHeight: 18, color: SMART.warning },
  right: { alignItems: 'flex-end', gap: 2 },
  price: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: SMART.text, fontVariant: ['tabular-nums'] },
  qtyBadge: { fontSize: 15, fontWeight: '700', color: SMART.textMuted },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  qty: { minWidth: 22, textAlign: 'center', fontSize: 17, fontWeight: '700', color: SMART.text },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SMART.button,
  },
  roundDanger: { backgroundColor: SMART.dangerSoft },
  roundPressed: { opacity: 0.7 },
  disabled: { opacity: 0.35 },
});
