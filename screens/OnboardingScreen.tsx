import { Image, type ImageSource } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';
import { FREE_PURCHASES } from '@/constants/credits';
import { completeOnboarding } from '@/utils/onboarding';
import { ROUTES } from '@/utils/routes';

interface Slide {
  id: string;
  image: ImageSource;
  title: string;
  description: string;
}

const SLIDES: Slide[] = [
  {
    id: 'problema',
    image: require('@/assets/images/onboarding/problema.webp'),
    title: 'Já pagaste mais do que devias?',
    description: 'No caixa, um preço errado ou um produto a dobrar passa facilmente despercebido.',
  },
  {
    id: 'registar',
    image: require('@/assets/images/onboarding/registar.webp'),
    title: 'Regista enquanto compras',
    description: 'Junta os produtos ao carrinho da app, por escrito ou por voz, e vê sempre quanto vais pagar.',
  },
  {
    id: 'conferir',
    image: require('@/assets/images/onboarding/conferir.webp'),
    title: 'Confere antes de pagar',
    description: 'Compara o total da app com o talão. Se não bater certo, tens a lista e as fotos como prova.',
  },
];

/** Apresentação da app (só na primeira abertura): 3 passos e botões presos ao fundo. */
export default function OnboardingScreen() {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // Ilustração grande, mas a deixar espaço ao texto e aos botões (iPhone SE incluído)
  const imageSize = Math.round(Math.min(width - 48, height * 0.4, 320));
  const listRef = useRef<FlatList<Slide>>(null);
  const [index, setIndex] = useState(0);
  // Altura da área dos slides, para centrar a ilustração e o texto no espaço livre
  const [slideHeight, setSlideHeight] = useState<number | undefined>(undefined);
  const isLast = index === SLIDES.length - 1;

  const finish = async () => {
    await completeOnboarding();
    router.replace(ROUTES.home);
  };

  const goTo = (next: number) => {
    listRef.current?.scrollToIndex({ index: next, animated: true });
    setIndex(next);
  };

  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setIndex(Math.round(event.nativeEvent.contentOffset.x / width));
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <View style={styles.topBar}>
        {!isLast ? (
          <Pressable
            onPress={finish}
            accessibilityRole="button"
            accessibilityLabel="Saltar a apresentação"
            hitSlop={8}
            style={({ pressed }) => [styles.skip, pressed && styles.pressed]}
          >
            <Text style={styles.skipText}>Saltar</Text>
          </Pressable>
        ) : null}
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        keyExtractor={(slide) => slide.id}
        style={styles.list}
        onLayout={(event) => setSlideHeight(event.nativeEvent.layout.height)}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        onScrollEndDrag={onScrollEnd}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item }) => (
          <View style={[styles.slide, { width, height: slideHeight }]}>
            <Image
              source={item.image}
              style={[styles.image, { width: imageSize, height: imageSize }]}
              contentFit="contain"
              transition={150}
              accessible={false}
            />
            <Text style={styles.title} accessibilityRole="header">
              {item.title}
            </Text>
            <Text style={styles.description}>{item.description}</Text>
          </View>
        )}
      />

      <View style={styles.footer}>
        <View style={styles.dots} accessibilityLabel={`Passo ${index + 1} de ${SLIDES.length}`}>
          {SLIDES.map((slide, i) => (
            <View key={slide.id} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
        {isLast ? <Text style={styles.trial}>Começas com {FREE_PURCHASES} compras grátis. O histórico, as listas e as estatísticas são sempre grátis.</Text> : null}
        <Button
          title={isLast ? 'Começar' : 'Continuar'}
          iconRight={isLast ? undefined : 'arrow-forward'}
          onPress={isLast ? finish : () => goTo(index + 1)}
        />
      </View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.colors.background },
    topBar: {
      height: t.size.touch + 8,
      flexDirection: 'row',
      justifyContent: 'flex-end',
      paddingHorizontal: t.space.xs,
    },
    skip: { minHeight: t.size.touch, minWidth: t.size.touch, justifyContent: 'center', paddingHorizontal: t.space.sm },
    pressed: { opacity: 0.6 },
    skipText: { ...t.type.bodyStrong, color: t.colors.primary },
    slide: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: t.space.xxl, gap: t.space.md },
    list: { flex: 1 },
    image: { marginBottom: t.space.xs },
    title: { ...t.type.title, color: t.colors.text, textAlign: 'center', maxWidth: 420 },
    description: { ...t.type.body, color: t.colors.textMuted, textAlign: 'center', maxWidth: 420 },
    footer: { paddingHorizontal: t.space.lg, gap: t.space.md, width: '100%', maxWidth: 560, alignSelf: 'center' },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: t.space.xs },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.border },
    dotActive: { width: 24, backgroundColor: t.colors.primary },
    trial: { ...t.type.footnote, color: t.colors.textMuted, textAlign: 'center' },
  });
