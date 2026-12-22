/**
 * Notificações da versão web (PWA), enviadas pelo Worker em workers/push (Cloudflare).
 *
 * Se PUSH_SERVER_URL ficar vazio, a app não mostra nada sobre notificações na web
 * e o painel admin envia os avisos de pagamento directamente à Expo.
 */
// EXPO_PUBLIC_PUSH_URL só para testes locais (ex.: um servidor em localhost)
export const PUSH_SERVER_URL = process.env.EXPO_PUBLIC_PUSH_URL ?? 'https://confere-push.antoniojosebuaioteca.workers.dev';

/** Chave pública VAPID (a mesma de workers/push/wrangler.toml). A privada só existe na Cloudflare. */
export const VAPID_PUBLIC_KEY = 'BI1GhzyHLupYvUdNJysJaBwEi0-Tma2h0LgszvRO7xKw0iTtJTSAKj22dhUKWv3G9fRureJWMnvou2VrKAt1Das';
