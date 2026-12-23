import { Platform } from 'react-native';

/**
 * Em que browser/telemóvel está a versão web (para dar as instruções certas a cada pessoa).
 * Na app nativa e na renderização estática tudo devolve `false`.
 */

const nav = (): (Navigator & { standalone?: boolean }) | null =>
  Platform.OS === 'web' && typeof navigator !== 'undefined' ? navigator : null;

const ua = () => nav()?.userAgent ?? '';

/** iPhone ou iPad (o iPad recente diz que é um Mac, mas tem ecrã táctil). */
export function isIOSWeb(): boolean {
  const n = nav();
  if (!n) return false;
  return /iPad|iPhone|iPod/.test(n.userAgent) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1);
}

export function isAndroidWeb(): boolean {
  return /Android/i.test(ua());
}

/** O Chrome do iPhone (no iPhone usa o motor do Safari, mas o microfone funciona melhor). */
export function isChromeIOS(): boolean {
  return isIOSWeb() && /CriOS/.test(ua());
}

/** Aberta pelo ícone do ecrã principal (como app), e não dentro do browser. */
export function isStandalone(): boolean {
  const n = nav();
  if (!n) return false;
  if (n.standalone) return true;
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches === true;
  } catch {
    return false;
  }
}

/** A mesma página, a abrir no Chrome do iPhone. */
export function chromeUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const { protocol, host, pathname, search } = window.location;
  return `${protocol === 'http:' ? 'googlechrome' : 'googlechromes'}://${host}${pathname}${search}`;
}

export function openInChrome(): void {
  const url = chromeUrl();
  if (url) window.location.href = url;
}

export type InAppBrowser = 'facebook' | 'instagram' | 'tiktok' | 'outra app';

/**
 * Aberto dentro de outra app (o browser interno do Facebook, Instagram, TikTok…): aí não dá para
 * instalar e os dados podem perder-se. O do WhatsApp não se distingue do Safari/Chrome (usa-os
 * por dentro); para esse caso os passos dizem como abrir no browser.
 */
export function inAppBrowser(): InAppBrowser | null {
  const agent = ua();
  // A app instalada no iPhone também não tem "Safari" no agente: não é um browser interno
  if (!agent || isStandalone()) return null;
  if (/Instagram/i.test(agent)) return 'instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(agent)) return 'facebook';
  if (/musical_ly|BytedanceWebview|TikTok/i.test(agent)) return 'tiktok';
  // WebView do Android (marca "; wv)") ou apps do iPhone sem "Safari" no agente
  if (/; wv\)/.test(agent) || (isIOSWeb() && !/Safari\//.test(agent) && !/CriOS|FxiOS|EdgiOS/.test(agent))) return 'outra app';
  return null;
}

/** Computador (sem ecrã táctil de telemóvel/tablet). */
export function isDesktopWeb(): boolean {
  return !!nav() && !isIOSWeb() && !isAndroidWeb() && !/Mobi/i.test(ua());
}
