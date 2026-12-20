import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState, type ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppHeader, Badge, Button, Card, Chip, Money, Screen, TextField } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { parsePrice } from '@/utils/price';
import { ROUTES } from '@/utils/routes';

type PromotionType = 'percentage' | 'buyXPayY' | 'buyXGetDiscount' | 'fixedPrice';
type Deal = 'excellent' | 'good' | 'fair' | 'poor';
type IconName = ComponentProps<typeof Ionicons>['name'];

interface Result {
  originalTotal: number;
  finalTotal: number;
  savings: number;
  realDiscount: number;
  deal: Deal;
}

const PROMOTIONS: { value: PromotionType; label: string; icon: IconName }[] = [
  { value: 'percentage', label: 'Desconto em %', icon: 'pricetag-outline' },
  { value: 'buyXPayY', label: 'Leve X, pague Y', icon: 'gift-outline' },
  { value: 'buyXGetDiscount', label: 'Compre X, ganhe %', icon: 'cart-outline' },
  { value: 'fixedPrice', label: 'Preço novo', icon: 'trending-down-outline' },
];

const QUICK_PERCENTAGES = [10, 15, 20, 25, 30, 50];

const DEALS: Record<Deal, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  excellent: { label: 'Excelente promoção', tone: 'success' },
  good: { label: 'Boa promoção', tone: 'success' },
  fair: { label: 'Promoção razoável', tone: 'warning' },
  poor: { label: 'Desconto pequeno', tone: 'danger' },
};

const toInt = (text: string) => parseInt(text, 10);

/** Calcula o resultado e, quando os valores não fazem sentido, a mensagem de erro do campo certo. */
function calculate(
  type: PromotionType,
  fields: { price: string; discount: string; buy: string; pay: string; newPrice: string }
): { result: Result | null; errors: Partial<Record<'discount' | 'pay' | 'newPrice', string>> } {
  const price = parsePrice(fields.price);
  const discount = fields.discount.trim() ? parsePrice(fields.discount) : NaN;
  const errors: Partial<Record<'discount' | 'pay' | 'newPrice', string>> = {};

  if ((type === 'percentage' || type === 'buyXGetDiscount') && discount > 100) {
    errors.discount = 'O desconto vai de 0 a 100%.';
  }
  const buy = toInt(fields.buy);
  const pay = toInt(fields.pay);
  if (type === 'buyXPayY' && buy > 0 && pay > 0 && pay >= buy) {
    errors.pay = 'Tens de pagar menos unidades do que levas.';
  }
  const newPrice = parsePrice(fields.newPrice);
  if (type === 'fixedPrice' && price > 0 && newPrice > 0 && newPrice >= price) {
    errors.newPrice = 'O preço novo tem de ser mais baixo do que o original.';
  }

  if (price <= 0 || Object.keys(errors).length) return { result: null, errors };

  let originalTotal: number;
  let finalTotal: number;
  switch (type) {
    case 'percentage':
      if (isNaN(discount) || discount < 0) return { result: null, errors };
      originalTotal = price;
      finalTotal = price * (1 - discount / 100);
      break;
    case 'buyXPayY':
      if (isNaN(buy) || isNaN(pay) || buy <= 0 || pay <= 0) return { result: null, errors };
      originalTotal = price * buy;
      finalTotal = price * pay;
      break;
    case 'buyXGetDiscount':
      if (isNaN(buy) || isNaN(discount) || buy <= 0 || discount < 0) return { result: null, errors };
      originalTotal = price * buy;
      finalTotal = originalTotal * (1 - discount / 100);
      break;
    case 'fixedPrice':
      if (newPrice <= 0) return { result: null, errors };
      originalTotal = price;
      finalTotal = newPrice;
      break;
  }

  const savings = originalTotal - finalTotal;
  const realDiscount = (savings / originalTotal) * 100;
  const deal: Deal = realDiscount >= 40 ? 'excellent' : realDiscount >= 25 ? 'good' : realDiscount >= 10 ? 'fair' : 'poor';
  return { result: { originalTotal, finalTotal, savings, realDiscount, deal }, errors };
}

const formatPercent = (value: number) => `${(Math.round(value * 10) / 10).toString().replace('.', ',')}%`;

export default function DiscountCalculatorScreen() {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const [promotionType, setPromotionType] = useState<PromotionType>('percentage');
  const [originalPrice, setOriginalPrice] = useState('');
  const [discountValue, setDiscountValue] = useState('');
  const [buyQuantity, setBuyQuantity] = useState('');
  const [payQuantity, setPayQuantity] = useState('');
  const [finalPrice, setFinalPrice] = useState('');

  const { result, errors } = useMemo(
    () =>
      calculate(promotionType, {
        price: originalPrice,
        discount: discountValue,
        buy: buyQuantity,
        pay: payQuantity,
        newPrice: finalPrice,
      }),
    [promotionType, originalPrice, discountValue, buyQuantity, payQuantity, finalPrice]
  );

  const hasValues = [originalPrice, discountValue, buyQuantity, payQuantity, finalPrice].some((v) => v.trim());
  const perUnit = promotionType === 'buyXPayY' || promotionType === 'buyXGetDiscount';

  const clearAll = () => {
    setOriginalPrice('');
    setDiscountValue('');
    setBuyQuantity('');
    setPayQuantity('');
    setFinalPrice('');
  };

  const percentSuffix = <Text style={styles.suffix}>%</Text>;

  const discountField = (
    <>
      <TextField
        label={promotionType === 'buyXGetDiscount' ? 'Desconto que ganhas' : 'Desconto'}
        placeholder="Ex.: 30"
        value={discountValue}
        onChangeText={setDiscountValue}
        keyboardType="decimal-pad"
        inputMode="decimal"
        accessory={percentSuffix}
        error={errors.discount}
      />
      <View style={styles.chips}>
        {QUICK_PERCENTAGES.map((percent) => (
          <Chip
            key={percent}
            label={`${percent}%`}
            selected={parsePrice(discountValue) === percent && discountValue.trim() !== ''}
            onPress={() => setDiscountValue(String(percent))}
          />
        ))}
      </View>
    </>
  );

  const deal = result ? DEALS[result.deal] : null;

  return (
    <Screen header={<AppHeader title="Calculadora de desconto" back backFallback={ROUTES.more} />}>
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>Tipo de promoção</Text>
        <View style={styles.chips}>
          {PROMOTIONS.map((promotion) => (
            <Chip
              key={promotion.value}
              label={promotion.label}
              icon={promotion.icon}
              selected={promotionType === promotion.value}
              onPress={() => setPromotionType(promotion.value)}
            />
          ))}
        </View>
      </View>

      <TextField
        label={perUnit ? 'Preço de cada unidade' : 'Preço original'}
        variant="money"
        placeholder="Ex.: 1 500"
        value={originalPrice}
        onChangeText={setOriginalPrice}
      />

      {promotionType === 'percentage' ? discountField : null}

      {promotionType === 'buyXPayY' ? (
        <View style={styles.pair}>
          <TextField
            label="Levas"
            placeholder="Ex.: 3"
            value={buyQuantity}
            onChangeText={setBuyQuantity}
            keyboardType="number-pad"
            inputMode="numeric"
            containerStyle={styles.half}
          />
          <TextField
            label="Pagas"
            placeholder="Ex.: 2"
            value={payQuantity}
            onChangeText={setPayQuantity}
            keyboardType="number-pad"
            inputMode="numeric"
            containerStyle={styles.half}
            error={errors.pay}
          />
        </View>
      ) : null}

      {promotionType === 'buyXGetDiscount' ? (
        <>
          <TextField
            label="Quantas unidades compras"
            placeholder="Ex.: 2"
            value={buyQuantity}
            onChangeText={setBuyQuantity}
            keyboardType="number-pad"
            inputMode="numeric"
          />
          {discountField}
        </>
      ) : null}

      {promotionType === 'fixedPrice' ? (
        <TextField
          label="Preço novo"
          variant="money"
          placeholder="Ex.: 1 200"
          value={finalPrice}
          onChangeText={setFinalPrice}
          error={errors.newPrice}
        />
      ) : null}

      {result && deal ? (
        <Card tone="primary" padding="lg" accessibilityLabel="Resultado">
          <View style={styles.resultTop}>
            <Text style={styles.resultLabel}>Pagas</Text>
            <Badge label={deal.label} tone={deal.tone} />
          </View>
          <Money value={result.finalTotal} size="money" tone="primary" />

          <View style={styles.divider} />

          <View style={styles.resultRow}>
            <Text style={styles.rowLabel}>Poupas</Text>
            <View style={styles.rowValue}>
              <Money value={result.savings} size="bodyStrong" tone="success" />
              <Text style={styles.percent}>{formatPercent(result.realDiscount)} de desconto</Text>
            </View>
          </View>
          <View style={styles.resultRow}>
            <Text style={styles.rowLabel}>Preço original</Text>
            <Money value={result.originalTotal} size="body" tone="muted" style={styles.strike} />
          </View>

          <View style={styles.tip}>
            <Ionicons name="bulb-outline" size={20} color={theme.colors.textMuted} />
            <Text style={styles.tipText}>
              {result.realDiscount >= 25
                ? 'Vale mesmo a pena. Aproveita!'
                : result.realDiscount >= 10
                  ? 'Desconto moderado. Compara com outros supermercados.'
                  : 'Desconto pequeno. Procura outras opções.'}
            </Text>
          </View>
        </Card>
      ) : (
        <Text style={styles.hint}>Escreve os valores da promoção para veres quanto pagas e quanto poupas.</Text>
      )}

      {hasValues ? <Button title="Limpar valores" icon="refresh" variant="ghost" onPress={clearAll} /> : null}
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    section: { gap: t.space.xs },
    sectionLabel: { ...t.type.footnote, fontWeight: '600', color: t.colors.text },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs },
    suffix: { ...t.type.bodyStrong, color: t.colors.textMuted, paddingRight: t.space.sm },
    pair: { flexDirection: 'row', gap: t.space.sm, alignItems: 'flex-start' },
    half: { flex: 1 },
    resultTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: t.space.xs },
    resultLabel: { ...t.type.bodyStrong, color: t.colors.text },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: t.colors.border },
    resultRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: t.space.sm },
    rowLabel: { ...t.type.body, color: t.colors.text },
    rowValue: { alignItems: 'flex-end' },
    percent: { ...t.type.caption, color: t.colors.success },
    strike: { textDecorationLine: 'line-through' },
    tip: { flexDirection: 'row', gap: t.space.xs, alignItems: 'flex-start' },
    tipText: { ...t.type.footnote, flex: 1, color: t.colors.textMuted },
    hint: { ...t.type.footnote, color: t.colors.textMuted, textAlign: 'center', paddingHorizontal: t.space.md },
  });
