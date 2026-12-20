import Ionicons from '@expo/vector-icons/Ionicons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { recognizeText, type OcrBlock, type OcrResult } from 'rn-mlkit-ocr';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  Chip,
  IconButton,
  ListItem,
  Money,
  Screen,
  Sheet,
  TextField,
  VoiceButton,
  VoiceStatus,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useAudioFeedback } from '@/context/AudioFeedbackProvider';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { useVoiceInput } from '@/hooks/use-voice-input';
import { FavoritesService } from '@/services/FavoritesService';
import { PriceAlertService, type PriceAlert } from '@/services/PriceAlertService';
import { PriceComparisonService } from '@/services/PriceComparisonService';
import { CartsStorage, type Cart, type CartItem } from '@/utils/carts-storage';
import { requireEditAccess } from '@/utils/paywall';
import { toPersistableImageUri } from '@/utils/persistable-image';
import { extractPrice, formatKz, parsePrice, parseSpokenItem } from '@/utils/price';
import { cartRoute, goBackOr } from '@/utils/routes';
import { showToast } from '@/utils/toast';

type IconName = ComponentProps<typeof Ionicons>['name'];

// O OCR usa o ML Kit (Android/iOS); não existe implementação web
const OCR_SUPPORTED = Platform.OS !== 'web';

/** Produtos comuns em Angola, para escolher com um toque. */
const QUICK_PRODUCTS = [
  'Arroz',
  'Óleo',
  'Açúcar',
  'Farinha de trigo',
  'Fuba',
  'Feijão',
  'Sal',
  'Leite',
  'Ovos',
  'Pão',
  'Café',
  'Tomate',
  'Cebola',
  'Alho',
  'Batata',
  'Gasosa',
  'Água',
  'Cerveja',
  'Sabão',
  'Detergente',
];

/** Valores comuns em Kz. */
const QUICK_PRICES = [
  50, 100, 150, 200, 250, 300, 400, 500, 600, 700, 800, 900, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 10000,
];

const shortKz = (value: number) =>
  value >= 1000 ? `${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1).replace('.', ',')} mil` : `${value}`;

/** Lê o preço e o nome de uma etiqueta fotografada (blocos de texto do ML Kit). */
function analyzeProductLabel(ocrResult: OcrResult): { price: string; name: string } | null {
  if (!ocrResult?.blocks?.length) return null;

  const blocks = ocrResult.blocks
    .map((block: OcrBlock) => ({
      text: block.text.trim(),
      height: block.frame.height,
      centerX: block.frame.x + block.frame.width / 2,
      centerY: block.frame.y + block.frame.height / 2,
    }))
    .filter((block) => block.text.length > 0);
  if (!blocks.length) return null;

  // 1.º blocos com "Kz"/"AKZ" (mais fiável); 2.º um número num intervalo de preço razoável
  let priceBlock: ((typeof blocks)[number] & { price: string }) | null = null;
  for (const block of blocks) {
    if (!/a?kz/i.test(block.text)) continue;
    const match = block.text.match(/(\d{1,3}(?:[.,]\d{3})*(?:,\d{2})?)\s*(?:akz|kz)/i);
    if (match) {
      priceBlock = { ...block, price: match[1].replace(/\./g, '').replace(',', '.') };
      break;
    }
  }
  if (!priceBlock) {
    for (const block of blocks) {
      const match = block.text.match(/\d{1,3}(?:[.,]\d{3})*(?:,\d{2})?/);
      if (!match) continue;
      const normalized = match[0].replace(/\./g, '').replace(',', '.');
      const value = parseFloat(normalized);
      if (value >= 50 && value <= 200000) {
        priceBlock = { ...block, price: normalized };
        break;
      }
    }
  }
  if (!priceBlock) return null;

  // O nome é o bloco de texto mais próximo acima do preço (os maiores têm prioridade)
  let bestName: (typeof blocks)[number] | null = null;
  let bestScore = Infinity;
  for (const block of blocks) {
    if (/^\d+[.,\s]*\d*$/.test(block.text) || block.text.length < 3 || block.text === priceBlock.text) continue;
    const vertical = priceBlock.centerY - block.centerY;
    const horizontal = Math.abs(priceBlock.centerX - block.centerX);
    if (vertical > 0 && vertical < 300 && horizontal < 200) {
      const score = vertical + horizontal * 0.5 + (block.height > 30 ? -50 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestName = block;
      }
    }
  }
  return { price: priceBlock.price, name: bestName ? bestName.text.toUpperCase() : '' };
}

export default function AddProductScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ id: string }>();
  const cartId = String(params.id);
  const { playBeepSound } = useAudioFeedback();

  const [cart, setCart] = useState<Cart | null>(null);
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [focusedField, setFocusedField] = useState<'name' | 'price'>('name');
  const [sumMode, setSumMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [photoSheet, setPhotoSheet] = useState(false);

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [frequent, setFrequent] = useState<Set<string>>(new Set());
  const [priceAlert, setPriceAlert] = useState<PriceAlert | null>(null);

  // Leitura de etiquetas (só no telemóvel)
  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [reading, setReading] = useState(false);

  useEffect(() => {
    CartsStorage.getCartById(cartId)
      .then(setCart)
      .catch((error) => console.error('Erro ao carregar carrinho:', error));
    FavoritesService.detectFrequentProducts(2)
      .then((favorites) => setFrequent(new Set(favorites.map((f) => f.name.toLowerCase()))))
      .catch(() => {});
  }, [cartId]);

  const unitPrice = parsePrice(price);
  const qty = Math.max(0, parseInt(quantity, 10) || 0);
  const subtotal = unitPrice > 0 && qty > 0 ? unitPrice * qty : 0;

  // Aviso de preço (promoção / mais caro do que o costume), calculado enquanto a pessoa escreve
  useEffect(() => {
    const productName = name.trim();
    if (!cart?.supermarket || productName.length < 2 || !(unitPrice > 0)) {
      const timer = setTimeout(() => setPriceAlert(null), 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      PriceAlertService.analyzePriceInSupermarket(productName, unitPrice, cart.supermarket)
        .then((alert) => setPriceAlert(alert && alert.type !== 'normal' ? alert : null))
        .catch(() => setPriceAlert(null));
    }, 400);
    return () => clearTimeout(timer);
  }, [cart?.supermarket, name, unitPrice]);

  const changeName = (text: string) => {
    setName(text);
    setNameError(null);
    if (text.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    PriceComparisonService.suggestProducts(text)
      .then((found) => setSuggestions(found.filter((s) => s.toLowerCase() !== text.trim().toLowerCase())))
      .catch(() => setSuggestions([]));
  };

  // Voz: no nome aceita a frase toda ("arroz dois mil e quinhentos"); no preço só o valor
  const voice = useVoiceInput((text) => {
    if (focusedField === 'price') {
      const spoken = extractPrice(text);
      if (spoken) setPrice(spoken);
      setPriceError(null);
      return;
    }
    const spoken = parseSpokenItem(text);
    if (spoken.name) changeName(spoken.name);
    if (spoken.price) setPrice(spoken.price);
  });

  const pickSuggestion = (value: string) => {
    setName(value);
    setSuggestions([]);
  };

  const pickQuickPrice = (value: number) => {
    setPrice(String(sumMode ? (parsePrice(price) || 0) + value : value));
    setPriceError(null);
  };

  // ── Foto ─────────────────────────────────────────────────────────────────
  const takePhoto = async () => {
    setPhotoSheet(false);
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showToast('Sem permissão para usar a câmara. Activa-a nas definições.', { tone: 'danger' });
      return;
    }
    try {
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.7,
      });
      if (!result.canceled && result.assets[0]) setImageUri(await toPersistableImageUri(result.assets[0].uri));
    } catch (error) {
      console.error('Erro ao tirar foto:', error);
      showToast('Não foi possível tirar a foto.', { tone: 'danger' });
    }
  };

  const pickPhoto = async () => {
    setPhotoSheet(false);
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showToast('Sem permissão para ver as fotos. Activa-a nas definições.', { tone: 'danger' });
      return;
    }
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.7,
      });
      if (!result.canceled && result.assets[0]) setImageUri(await toPersistableImageUri(result.assets[0].uri));
    } catch (error) {
      console.error('Erro ao escolher foto:', error);
      showToast('Não foi possível usar essa foto.', { tone: 'danger' });
    }
  };

  // ── Etiqueta (OCR) ───────────────────────────────────────────────────────
  const toggleCamera = async () => {
    if (cameraOpen) {
      setCameraOpen(false);
      return;
    }
    const granted = cameraPermission?.granted || (await requestCameraPermission()).granted;
    if (!granted) {
      showToast('Sem permissão para usar a câmara. Activa-a nas definições.', { tone: 'danger' });
      return;
    }
    setCameraOpen(true);
  };

  const readLabel = async () => {
    if (!cameraRef.current) return;
    setReading(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.8 });
      const data = analyzeProductLabel(await recognizeText(photo.uri, 'latin'));
      const value = data ? parseFloat(data.price) : NaN;
      if (data && value > 0) {
        setPrice(data.price.replace('.', ','));
        if (data.name.length >= 3) changeName(data.name);
        playBeepSound();
        setCameraOpen(false);
        showToast(
          data.name.length >= 3
            ? `Etiqueta lida: ${formatKz(value)}`
            : `Preço lido: ${formatKz(value)}. Escreve o nome.`,
          { tone: 'success' },
        );
      } else {
        showToast('Não consegui ler o preço. Aproxima a etiqueta e tenta de novo.', { tone: 'danger' });
      }
    } catch (error) {
      console.error('Erro ao ler etiqueta:', error);
      showToast('Não foi possível ler a etiqueta. Tenta de novo.', { tone: 'danger' });
    } finally {
      setReading(false);
    }
  };

  // ── Guardar ──────────────────────────────────────────────────────────────
  const save = async () => {
    const productName = name.trim();
    let valid = true;
    if (!productName) {
      setNameError('Escreve ou diz o nome do produto.');
      valid = false;
    }
    if (price.trim() && !(unitPrice > 0)) {
      setPriceError('Escreve um preço maior que zero, ou deixa vazio para definir depois.');
      valid = false;
    }
    if (!valid) return;
    if (!(await requireEditAccess())) return;

    setSaving(true);
    try {
      const current = await CartsStorage.getCartById(cartId);
      if (!current) {
        showToast('Este carrinho já não existe.', { tone: 'danger' });
        return;
      }
      const product: CartItem = {
        id: Date.now().toString(),
        name: productName,
        price: unitPrice > 0 ? unitPrice : 0,
        quantity: Math.max(1, qty),
        imageUri: imageUri ?? undefined,
      };
      const items = [...current.items, product];
      const next: Cart = { ...current, items, total: items.reduce((sum, item) => sum + item.price * item.quantity, 0) };
      await CartsStorage.updateCart(next);
      setCart(next);
      setSavedCount((count) => count + 1);
      setName('');
      setPrice('');
      setQuantity('1');
      setImageUri(null);
      setSuggestions([]);
      setPriceAlert(null);
      setFocusedField('name');
      showToast(`${productName} adicionado ao carrinho`, { tone: 'success' });
    } catch (error) {
      console.error('Erro ao guardar produto:', error);
      showToast('Não foi possível guardar o produto. Tenta de novo.', { tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const backToCart = () => goBackOr(cartRoute(cartId));

  // Orçamento de hoje: aviso enquanto escreve (não bloqueia)
  const budget = cart?.dailyBudget;
  const newTotal = (cart?.total ?? 0) + subtotal;
  const budgetNotice =
    budget && subtotal > 0 && newTotal >= budget * 0.8
      ? newTotal > budget
        ? {
            tone: 'danger' as const,
            text: `Com este produto passas o orçamento de hoje em ${formatKz(newTotal - budget)}.`,
          }
        : {
            tone: 'warning' as const,
            text: `Com este produto ficas com ${formatKz(budget - newTotal)} do orçamento de hoje.`,
          }
      : null;

  const subtitle = [cart?.supermarket, savedCount ? `${savedCount} adicionado${savedCount > 1 ? 's' : ''}` : null]
    .filter(Boolean)
    .join(' · ');

  return (
    <Screen
      header={<AppHeader title="Adicionar produto" subtitle={subtitle || undefined} back={backToCart} />}
      footer={
        <>
          <VoiceStatus voice={voice} />
          <View style={styles.footerRow}>
            <VoiceButton voice={voice} label={focusedField === 'price' ? 'preço' : 'nome e preço'} size={52} />
            <Button title="Adicionar ao carrinho" icon="add" onPress={save} loading={saving} style={styles.flex} />
            <IconButton icon="cart-outline" label="Voltar ao carrinho" variant="tinted" onPress={backToCart} />
          </View>
        </>
      }
    >
      {OCR_SUPPORTED ? (
        <Button
          title={cameraOpen ? 'Fechar câmara' : 'Ler etiqueta com a câmara'}
          icon={cameraOpen ? 'close' : 'scan-outline'}
          variant="secondary"
          onPress={toggleCamera}
        />
      ) : null}

      {OCR_SUPPORTED && cameraOpen ? (
        <View style={styles.camera}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" ref={cameraRef} />
          <View style={styles.cameraOverlay} pointerEvents="box-none">
            <Text style={styles.cameraHint}>Centra a etiqueta com o preço no quadrado</Text>
            <View style={styles.focusBox} />
            <Pressable
              onPress={readLabel}
              disabled={reading}
              accessibilityRole="button"
              accessibilityLabel="Ler etiqueta"
              style={({ pressed }) => [styles.shutter, pressed && styles.pressed]}
            >
              {reading ? <ActivityIndicator color={theme.colors.primary} /> : <View style={styles.shutterInner} />}
            </Pressable>
          </View>
        </View>
      ) : null}

      <Card>
        <TextField
          label="Produto"
          placeholder="Ex.: Arroz, óleo, leite"
          value={name}
          onChangeText={changeName}
          onFocus={() => setFocusedField('name')}
          error={nameError}
          autoCapitalize="sentences"
          returnKeyType="next"
        />
        {suggestions.length ? (
          <View style={styles.suggestions}>
            {suggestions.map((suggestion) => (
              <Pressable
                key={suggestion}
                onPress={() => pickSuggestion(suggestion)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}
              >
                <Ionicons name="time-outline" size={18} color={theme.colors.textSubtle} />
                <Text style={styles.suggestionText} numberOfLines={1}>
                  {suggestion}
                </Text>
                {frequent.has(suggestion.toLowerCase()) ? <Badge label="Frequente" tone="primary" /> : null}
              </Pressable>
            ))}
          </View>
        ) : null}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          contentContainerStyle={styles.chips}
        >
          {QUICK_PRODUCTS.map((product) => (
            <Chip key={product} label={product} selected={name === product} onPress={() => changeName(product)} />
          ))}
        </ScrollView>
      </Card>

      <Card>
        <TextField
          label="Preço por unidade"
          placeholder="Opcional"
          variant="money"
          value={price}
          onChangeText={(text) => {
            setPrice(text);
            setPriceError(null);
          }}
          onFocus={() => setFocusedField('price')}
          error={priceError}
          returnKeyType="done"
          onSubmitEditing={save}
        />
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          contentContainerStyle={styles.chips}
        >
          <Chip label="Somar" icon="add-circle-outline" selected={sumMode} onPress={() => setSumMode(!sumMode)} />
          {QUICK_PRICES.map((value) => (
            <Chip key={value} label={shortKz(value)} onPress={() => pickQuickPrice(value)} />
          ))}
        </ScrollView>
        {sumMode ? <Text style={styles.hint}>Cada valor que tocares é somado ao preço.</Text> : null}

        <View style={styles.quantityRow}>
          <Text style={styles.fieldLabel}>Quantidade</Text>
          <View style={styles.stepper}>
            <IconButton
              icon="remove"
              label="Menos um"
              variant="tinted"
              disabled={qty <= 1}
              onPress={() => setQuantity(String(Math.max(1, qty - 1)))}
            />
            <TextInput
              value={quantity}
              onChangeText={(text) => setQuantity(text.replace(/\D/g, ''))}
              onBlur={() => !(qty > 0) && setQuantity('1')}
              keyboardType="number-pad"
              inputMode="numeric"
              accessibilityLabel="Quantidade"
              style={styles.quantityInput}
              selectTextOnFocus
            />
            <IconButton icon="add" label="Mais um" variant="tinted" onPress={() => setQuantity(String(qty + 1))} />
          </View>
        </View>

        {subtotal > 0 ? (
          <View style={styles.subtotal}>
            <Text style={styles.fieldLabel}>Subtotal</Text>
            <Money value={subtotal} size="subtitle" />
          </View>
        ) : null}
      </Card>

      {budgetNotice ? <Notice tone={budgetNotice.tone} icon="wallet-outline" text={budgetNotice.text} /> : null}
      {priceAlert ? (
        <Notice
          tone={priceAlert.type === 'warning' ? 'warning' : 'success'}
          icon={priceAlert.type === 'warning' ? 'trending-up' : 'pricetag'}
          title={priceAlert.title}
          text={priceAlert.message}
        />
      ) : null}

      {imageUri ? (
        <Card padding="none">
          <Image source={{ uri: imageUri }} style={styles.photo} contentFit="cover" />
          <ListItem icon="trash-outline" title="Tirar a foto" destructive onPress={() => setImageUri(null)} />
        </Card>
      ) : (
        <Button
          title="Adicionar foto (opcional)"
          icon="camera-outline"
          variant="ghost"
          onPress={() => setPhotoSheet(true)}
        />
      )}

      <Sheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="Foto do produto">
        <Card padding="none">
          <ListItem icon="camera-outline" title="Tirar foto" divider onPress={takePhoto} />
          <ListItem icon="images-outline" title="Escolher das fotos" onPress={pickPhoto} />
        </Card>
      </Sheet>
    </Screen>
  );
}

/** Aviso que não bloqueia (orçamento, promoção, preço acima do costume). */
function Notice({
  tone,
  icon,
  title,
  text,
}: {
  tone: 'success' | 'warning' | 'danger';
  icon: IconName;
  title?: string;
  text: string;
}) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color = theme.colors[tone];
  const background = {
    success: theme.colors.successSoft,
    warning: theme.colors.warningSoft,
    danger: theme.colors.dangerSoft,
  }[tone];
  return (
    <View style={[styles.notice, { backgroundColor: background }]} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={22} color={color} />
      <View style={styles.flex}>
        {title ? <Text style={[styles.noticeTitle, { color }]}>{title}</Text> : null}
        <Text style={styles.noticeText}>{text}</Text>
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    flex: { flex: 1 },
    pressed: { opacity: 0.7 },
    footerRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
    chips: { gap: t.space.xs, paddingVertical: 2 },
    suggestions: {
      borderRadius: t.radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
      overflow: 'hidden',
    },
    suggestion: {
      minHeight: t.size.touch + 4,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.xs,
      paddingHorizontal: t.space.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.colors.divider,
      backgroundColor: t.colors.surface,
    },
    suggestionText: { ...t.type.body, flex: 1, color: t.colors.text },
    hint: { ...t.type.caption, color: t.colors.textMuted },
    quantityRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    fieldLabel: { ...t.type.footnote, fontWeight: '600', color: t.colors.text },
    stepper: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs },
    quantityInput: {
      ...t.type.subtitle,
      width: 64,
      minHeight: t.size.touch,
      textAlign: 'center',
      color: t.colors.text,
      borderRadius: t.radius.md,
      borderWidth: 1.5,
      borderColor: t.colors.border,
      backgroundColor: t.colors.surface,
      fontVariant: ['tabular-nums'],
    },
    subtotal: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: t.space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.colors.divider,
    },
    notice: { flexDirection: 'row', gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.lg },
    noticeTitle: { ...t.type.bodyStrong },
    noticeText: { ...t.type.footnote, color: t.colors.text },
    photo: { width: '100%', aspectRatio: 4 / 3, backgroundColor: t.colors.surfaceMuted },
    camera: { height: 420, borderRadius: t.radius.lg, overflow: 'hidden', backgroundColor: '#000000' },
    cameraOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: t.space.md,
    },
    cameraHint: {
      ...t.type.footnote,
      color: '#FFFFFF',
      backgroundColor: 'rgba(0, 0, 0, 0.55)',
      paddingHorizontal: t.space.sm,
      paddingVertical: 6,
      borderRadius: t.radius.pill,
      overflow: 'hidden',
    },
    focusBox: { width: '80%', height: 180, borderWidth: 3, borderColor: '#FFFFFF', borderRadius: t.radius.md },
    shutter: {
      width: 72,
      height: 72,
      borderRadius: 36,
      backgroundColor: 'rgba(255, 255, 255, 0.9)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    shutterInner: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: '#FFFFFF',
      borderWidth: 3,
      borderColor: t.colors.primary,
    },
  });
