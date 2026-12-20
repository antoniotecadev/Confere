import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState, type ComponentProps } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Button,
  Card,
  EmptyState,
  IconButton,
  ImageViewer,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  Sheet,
  SkeletonList,
  TextField,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useAudioFeedback } from '@/context/AudioFeedbackProvider';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { CartsStorage, type Cart } from '@/utils/carts-storage';
import { ComparisonsStorage, type Comparison } from '@/utils/comparisons-storage';
import { formatShortDate } from '@/utils/date';
import { toPersistableImageUri } from '@/utils/persistable-image';
import { formatKz, parsePrice, priceToInput } from '@/utils/price';
import { cartRoute, goBackOr, ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';

type IconName = ComponentProps<typeof Ionicons>['name'];
type Outcome = 'match' | 'over' | 'under';

const outcomeOf = (comparison: Comparison): Outcome =>
  comparison.matches ? 'match' : comparison.difference > 0 ? 'over' : 'under';

export default function ComparisonScreen() {
  const styles = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ id?: string; cartId?: string }>();
  const { playPositiveSound, playNegativeSound } = useAudioFeedback();

  // /carrinho/<id>/conferir (o `cartId` é dos endereços antigos)
  const cartId = params.id ?? params.cartId;

  const [cart, setCart] = useState<Cart | null | undefined>(undefined);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [charged, setCharged] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoSheet, setPhotoSheet] = useState(false);
  const [viewPhoto, setViewPhoto] = useState<string | null>(null);

  useEffect(() => {
    if (!cartId) return;
    let alive = true;
    Promise.all([CartsStorage.getCartById(cartId), ComparisonsStorage.getComparisonByCartId(cartId)])
      .then(([found, existing]) => {
        if (!alive) return;
        setCart(found);
        if (existing) {
          setComparison(existing);
          setCharged(priceToInput(existing.chargedTotal));
          setPhotos(existing.receiptPhotos ?? []);
        }
      })
      .catch((err) => {
        console.error('Erro ao carregar a conferência:', err);
        if (alive) setCart(null);
      });
    return () => {
      alive = false;
    };
  }, [cartId]);

  const back = () => goBackOr(cartId ? cartRoute(cartId) : ROUTES.checks);

  const chargedValue = parsePrice(charged);
  // Já conferido e o valor não mudou desde então: mostra o resultado
  const showingResult = !!comparison && Math.abs(comparison.chargedTotal - chargedValue) < 0.01;

  const compare = async () => {
    if (!cart || !cartId) return;
    if (!charged.trim() || !(chargedValue >= 0) || Number.isNaN(chargedValue)) {
      setError('Escreve o valor que pagaste na caixa.');
      return;
    }
    const difference = chargedValue - cart.total;
    const matches = Math.abs(difference) < 0.01;
    const next: Comparison = {
      id: comparison?.id ?? Date.now().toString(),
      cartId,
      supermarket: cart.supermarket,
      date: new Date().toISOString(),
      calculatedTotal: cart.total,
      chargedTotal: chargedValue,
      difference,
      matches,
      receiptPhotos: photos,
    };
    setComparison(next);
    if (difference > 0.009) playNegativeSound();
    else playPositiveSound();
    try {
      await ComparisonsStorage.saveComparison(next);
    } catch (err) {
      console.error('Erro ao guardar a conferência:', err);
      showToast('Não foi possível guardar a conferência.', { tone: 'danger' });
    }
  };

  const savePhotos = async (next: string[]) => {
    setPhotos(next);
    if (!comparison) return; // guardam-se junto com a conferência
    const updated = { ...comparison, receiptPhotos: next };
    setComparison(updated);
    try {
      await ComparisonsStorage.saveComparison(updated);
    } catch (err) {
      console.error('Erro ao guardar fotos:', err);
    }
  };

  const addPhoto = async (source: 'camera' | 'library') => {
    setPhotoSheet(false);
    const permission =
      source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (permission.status !== 'granted') {
      showToast(
        source === 'camera'
          ? 'Sem permissão para usar a câmara. Activa-a nas definições.'
          : 'Sem permissão para ver as fotos. Activa-a nas definições.',
        { tone: 'danger' },
      );
      return;
    }
    try {
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, allowsEditing: true };
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      if (!result.canceled && result.assets[0]) {
        // Talões precisam de mais resolução para continuarem legíveis
        const uri = await toPersistableImageUri(result.assets[0].uri, 1024);
        await savePhotos([...photos, uri]);
        showToast('Foto do talão guardada', { tone: 'success' });
      }
    } catch (err) {
      console.error('Erro ao adicionar foto:', err);
      showToast('Não foi possível usar essa foto.', { tone: 'danger' });
    }
  };

  const removePhoto = (index: number) => {
    const previous = photos;
    savePhotos(photos.filter((_, i) => i !== index));
    showToast('Foto removida', { action: { label: 'Desfazer', onPress: () => savePhotos(previous) } });
  };

  const share = async () => {
    if (!cart || !comparison) return;
    const outcome = outcomeOf(comparison);
    const lines = [
      `Conferência de compra — ${cart.supermarket}`,
      `Data: ${new Date(comparison.date).toLocaleDateString('pt-PT')}`,
      '',
      `Total dos produtos: ${formatKz(cart.total)}`,
      `Cobrado na caixa: ${formatKz(comparison.chargedTotal)}`,
      '',
      outcome === 'match'
        ? 'Resultado: o valor está certo.'
        : outcome === 'over'
          ? `Resultado: cobraram ${formatKz(Math.abs(comparison.difference))} a mais.`
          : `Resultado: cobraram ${formatKz(Math.abs(comparison.difference))} a menos.`,
      '',
      'Feito com a app Confere.',
    ];
    try {
      await Share.share({ message: lines.join('\n'), title: 'Conferência de compra' });
    } catch (err) {
      console.error('Erro ao partilhar:', err);
    }
  };

  if (!cartId || cart === null) {
    return (
      <Screen header={<AppHeader title="Conferir talão" back={back} />}>
        <EmptyState
          icon="cart-outline"
          title="Carrinho não encontrado"
          message="Este carrinho pode ter sido apagado."
          action={{ label: 'Ir para o Início', onPress: () => router.replace(ROUTES.home) }}
        />
      </Screen>
    );
  }

  if (cart === undefined) {
    return (
      <Screen header={<AppHeader title="Conferir talão" back={back} />}>
        <SkeletonList rows={3} />
      </Screen>
    );
  }

  const productCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <Screen
      header={<AppHeader title="Conferir talão" subtitle={cart.supermarket} back={back} />}
      footer={
        showingResult ? (
          <View style={styles.footerRow}>
            <Button title="Partilhar" icon="share-outline" variant="secondary" onPress={share} style={styles.flex} />
            <Button
              title="Concluir"
              icon="checkmark"
              onPress={() => router.dismissTo(ROUTES.home)}
              style={styles.flex}
            />
          </View>
        ) : (
          <Button title={comparison ? 'Conferir de novo' : 'Conferir'} icon="checkmark-done" onPress={compare} />
        )
      }
    >
      <Card>
        <Text style={styles.label}>Total dos teus produtos</Text>
        <Money value={cart.total} size="money" />
        <Text style={styles.caption}>
          {productCount} {productCount === 1 ? 'produto' : 'produtos'} · {formatShortDate(cart.date)}
        </Text>
      </Card>

      <TextField
        label="Quanto pagaste na caixa?"
        helper="Vê o total no talão e escreve-o aqui."
        placeholder="Ex.: 12 500"
        variant="money"
        value={charged}
        onChangeText={(text) => {
          setCharged(text);
          setError(null);
        }}
        error={error}
        returnKeyType="done"
        onSubmitEditing={compare}
      />

      {showingResult && comparison ? <Result comparison={comparison} /> : null}

      <SectionHeader title="Fotos do talão" />
      <Text style={styles.caption}>Guarda uma foto do talão como prova, caso precises de reclamar.</Text>
      {photos.length ? (
        <View style={styles.photos}>
          {photos.map((uri, index) => (
            <View key={uri} style={styles.photo}>
              <Pressable
                onPress={() => setViewPhoto(uri)}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Ver foto ${index + 1} do talão`}
                style={StyleSheet.absoluteFill}
              >
                <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
              </Pressable>
              <IconButton
                icon="close"
                label={`Remover foto ${index + 1}`}
                color="#FFFFFF"
                size={20}
                onPress={() => removePhoto(index)}
                style={styles.photoRemove}
              />
            </View>
          ))}
        </View>
      ) : null}
      <Button
        title={photos.length ? 'Adicionar outra foto' : 'Adicionar foto do talão'}
        icon="camera-outline"
        variant="ghost"
        onPress={() => setPhotoSheet(true)}
      />

      <Sheet visible={photoSheet} onClose={() => setPhotoSheet(false)} title="Foto do talão">
        <Card padding="none">
          <ListItem icon="camera-outline" title="Tirar foto" divider onPress={() => addPhoto('camera')} />
          <ListItem icon="images-outline" title="Escolher das fotos" onPress={() => addPhoto('library')} />
        </Card>
      </Sheet>
      <ImageViewer uri={viewPhoto} onClose={() => setViewPhoto(null)} />
    </Screen>
  );
}

function Result({ comparison }: { comparison: Comparison }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const outcome = outcomeOf(comparison);
  const amount = Math.abs(comparison.difference);
  const view: Record<Outcome, { icon: IconName; tone: 'success' | 'danger' | 'warning'; title: string; text: string }> =
    {
      match: {
        icon: 'checkmark-circle',
        tone: 'success',
        title: 'Está certo',
        text: 'O valor cobrado é igual ao total dos teus produtos.',
      },
      over: {
        icon: 'alert-circle',
        tone: 'danger',
        title: 'Cobraram a mais',
        text: 'Mostra o talão na caixa e pede para corrigirem.',
      },
      under: {
        icon: 'information-circle',
        tone: 'warning',
        title: 'Cobraram a menos',
        text: 'Confirma se algum produto ficou por passar na caixa.',
      },
    };
  const { icon, tone, title, text } = view[outcome];
  const soft = {
    success: theme.colors.successSoft,
    danger: theme.colors.dangerSoft,
    warning: theme.colors.warningSoft,
  }[tone];

  return (
    <View style={[styles.result, { backgroundColor: soft }]} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={56} color={theme.colors[tone]} />
      <Text style={[styles.resultTitle, { color: theme.colors[tone] }]}>{title}</Text>
      {outcome !== 'match' ? (
        <View style={styles.resultAmount}>
          <Text style={styles.label}>Diferença</Text>
          <Money value={amount} size="title" tone={tone} />
        </View>
      ) : null}
      <Text style={styles.resultText}>{text}</Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    flex: { flex: 1 },
    footerRow: { flexDirection: 'row', gap: t.space.sm },
    label: { ...t.type.footnote, fontWeight: '600', color: t.colors.textMuted },
    caption: { ...t.type.footnote, color: t.colors.textMuted },
    result: { alignItems: 'center', gap: t.space.xs, padding: t.space.lg, borderRadius: t.radius.lg },
    resultTitle: { ...t.type.title, textAlign: 'center' },
    resultAmount: { alignItems: 'center' },
    resultText: { ...t.type.body, color: t.colors.text, textAlign: 'center' },
    photos: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm },
    photo: {
      width: 104,
      height: 104,
      borderRadius: t.radius.md,
      overflow: 'hidden',
      backgroundColor: t.colors.surfaceMuted,
    },
    photoRemove: { position: 'absolute', top: 2, right: 2, backgroundColor: 'rgba(0, 0, 0, 0.55)', borderRadius: 22 },
  });
