import { Stack } from 'expo-router';
import { DarkTheme, DefaultTheme, ThemeProvider, type Theme as NavTheme } from 'expo-router/react-navigation';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { AppState, Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import { InstallGate } from '@/components/InstallGate';
import { PaywallHost } from '@/components/PaywallHost';
import { ToastHost } from '@/components/ui/ToastHost';
import { WebAlertHost } from '@/components/web-alert-host';
import { AudioFeedbackProvider } from '@/context/AudioFeedbackProvider';
import { SPLASH_BACKGROUND } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { initNotifications } from '@/services/NotificationService';
import { PremiumService } from '@/services/PremiumService';
import { syncWebPush } from '@/services/WebPush';
import { hideBootSplash } from '@/utils/boot-splash';
// Apanhar cedo o convite do browser para instalar a app (o Chrome só o envia uma vez)
import '@/utils/install-prompt';
import { getInstallGateVisible, loadInstallGate, subscribeInstallGate } from '@/utils/install-gate';
import { getOnboardingSeen, loadOnboardingSeen, subscribeOnboarding } from '@/utils/onboarding';
import { installWebAlert } from '@/utils/web-alert';

// Na web, o Alert.alert do react-native-web não faz nada: substitui-o por um modal
if (Platform.OS === 'web') {
  installWebAlert();
} else {
  // A splash do sistema fica até sabermos se mostramos a apresentação ou a app (evita um ecrã vazio)
  SplashScreen.preventAutoHideAsync().catch(() => {});
}

export default function RootLayout() {
  const theme = useTheme();
  // null enquanto lê do armazenamento (na renderização estática da web também é null)
  const onboardingSeen = useSyncExternalStore(subscribeOnboarding, getOnboardingSeen, () => null);
  // Web: o primeiro ecrã "Instala o Confere" (null enquanto lê a escolha guardada)
  const installGate = useSyncExternalStore(subscribeInstallGate, getInstallGateVisible, () => false);
  const ready = onboardingSeen !== null && installGate !== null;

  useEffect(() => {
    void loadOnboardingSeen();
    loadInstallGate();
  }, []);

  useEffect(() => {
    if (!ready) return;
    // Já sabemos o que mostrar: tira a splash (HTML na web, nativa no telemóvel)
    hideBootSplash();
    if (Platform.OS !== 'web') SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  useEffect(() => {
    initNotifications();
    void syncWebPush();

    // Calcula o acesso (Premium / teste grátis) ao abrir e sempre que a app volta ao primeiro plano
    void PremiumService.getAccess();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void PremiumService.getAccess();
    });
    return () => subscription.remove();
  }, []);

  // O fundo da navegação usa as cores do tema: evita o "flash" branco entre ecrãs e no modo escuro
  const navigationTheme = useMemo<NavTheme>(() => {
    const base = theme.scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: theme.colors.primary,
        background: theme.colors.background,
        card: theme.colors.surface,
        text: theme.colors.text,
        border: theme.colors.border,
      },
    };
  }, [theme]);

  // Igual à splash (fundo branco): na web a splash em HTML ainda está por cima
  if (!ready) return <View style={{ flex: 1, backgroundColor: SPLASH_BACKGROUND }} />;

  return (
    <SafeAreaProvider>
      <AudioFeedbackProvider>
        <ThemeProvider value={navigationTheme}>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: theme.colors.background },
              // Na web a transição é instantânea (o browser não anima bem); no telemóvel usa a nativa
              animation: Platform.OS === 'web' ? 'none' : 'default',
            }}
          >
            {/* Primeira vez: só a apresentação. Depois: a app (a apresentação deixa de estar acessível). */}
            <Stack.Protected guard={!onboardingSeen} redirectTo="(tabs)">
              <Stack.Screen name="onboarding" />
            </Stack.Protected>
            <Stack.Protected guard={onboardingSeen} redirectTo="onboarding">
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="carrinho/novo" />
              <Stack.Screen name="carrinho/[id]/index" />
              <Stack.Screen name="carrinho/[id]/produto" />
              <Stack.Screen name="carrinho/[id]/conferir" />
            </Stack.Protected>
          </Stack>
          <InstallGate />
          <StatusBar style={theme.scheme === 'dark' ? 'light' : 'dark'} />
          <PaywallHost />
          <ToastHost />
          {Platform.OS === 'web' && <WebAlertHost />}
        </ThemeProvider>
      </AudioFeedbackProvider>
    </SafeAreaProvider>
  );
}
