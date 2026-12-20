import { router, type Href } from 'expo-router';

/** Endereços dos ecrãs num só sítio (em português, funcionam ao recarregar e em links directos). */
export const ROUTES = {
  // Separadores (barra inferior)
  home: '/',
  shoppingList: '/lista',
  checks: '/conferir',
  statistics: '/estatisticas',
  more: '/mais',

  // Carrinho
  newCart: '/carrinho/novo',

  // Restantes ecrãs (abertos a partir de "Mais" ou de outros ecrãs)
  budget: '/orcamento',
  favorites: '/favoritos',
  prices: '/precos',
  calculator: '/calculadora',
  premium: '/premium',
  settings: '/definicoes',
  contact: '/contacto',
  onboarding: '/onboarding',
  adminLogin: '/admin/login',
} as const;

export const cartRoute = (id: string) => `/carrinho/${id}` as Href;
export const addProductRoute = (cartId: string) => `/carrinho/${cartId}/produto` as Href;
export const checkCartRoute = (cartId: string) => `/carrinho/${cartId}/conferir` as Href;

/**
 * Volta ao ecrã anterior; se não houver histórico (ex.: a página foi recarregada ou aberta por link),
 * vai para `fallback` em vez de não fazer nada.
 */
export function goBackOr(fallback: Href = ROUTES.home as Href) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
