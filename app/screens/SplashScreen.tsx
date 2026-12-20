import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { SPLASH_BACKGROUND } from '@/constants/theme';
import { hideBootSplash } from '@/utils/boot-splash';
import { ROUTES } from '@/utils/routes';

const ONBOARDING_KEY = '@confere:hasSeenOnboarding';

/**
 * Ecrã de arranque: é visualmente igual à splash do sistema (Android/iOS) e à splash em HTML do PWA
 * (logótipo em fundo branco), por isso a pessoa vê uma única splash contínua.
 * Não tem espera artificial: decide logo se mostra as boas-vindas ou o Início.
 */
export default function SplashScreen() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(ONBOARDING_KEY)
      .catch(() => null)
      .then((seen) => {
        if (cancelled) return;
        router.replace(seen === 'true' ? ROUTES.home : ROUTES.onboarding);
        hideBootSplash();
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <View style={styles.container} accessibilityLabel="Confere" accessible>
      <Image
        source={require('@/assets/images/splash-logo.png')}
        style={styles.logo}
        contentFit="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SPLASH_BACKGROUND,
  },
  // Mesma proporção da splash em HTML: 50% da largura, no máximo 240 px
  logo: { width: '50%', maxWidth: 240, aspectRatio: 480 / 463 },
});
