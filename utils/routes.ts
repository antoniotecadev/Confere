import { router, type Href } from 'expo-router';

/** Endereços dos ecrãs num só sítio. */
export const ROUTES = {
  home: '/screens/HomeScreen',
  premium: '/screens/PremiumScreen',
  contact: '/screens/ContactScreen',
  settings: '/screens/SettingsScreen',
  onboarding: '/screens/OnboardingScreen',
} as const;

/**
 * Volta ao ecrã anterior; se não houver histórico (ex.: a página foi recarregada ou aberta por link),
 * vai para `fallback` em vez de não fazer nada.
 */
export function goBackOr(fallback: Href = ROUTES.home as Href) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
