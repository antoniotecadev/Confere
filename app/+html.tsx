import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * HTML raiz da versão web (só é usado na renderização estática, nunca no Android/iOS).
 * - Liga o manifest do PWA e regista o service worker (public/sw.js) em produção.
 * - Mostra uma splash em HTML (logótipo em fundo branco, igual à do Android/iOS) até a app arrancar,
 *   para nunca aparecer um ecrã branco enquanto o JavaScript descarrega.
 */

// Ecrãs de arranque do iPhone com o PWA instalado (sem isto o iOS mostra um ecrã branco)
const IOS_STARTUP_IMAGES: [width: number, height: number, deviceWidth: number, deviceHeight: number, dpr: number][] = [
  [1320, 2868, 440, 956, 3],
  [1206, 2622, 402, 874, 3],
  [1290, 2796, 430, 932, 3],
  [1179, 2556, 393, 852, 3],
  [1284, 2778, 428, 926, 3],
  [1170, 2532, 390, 844, 3],
  [1125, 2436, 375, 812, 3],
  [1242, 2688, 414, 896, 3],
  [828, 1792, 414, 896, 2],
  [750, 1334, 375, 667, 2],
];

const bootSplashCss = `
#boot-splash {
  position: fixed; inset: 0; z-index: 2147483647;
  display: flex; align-items: center; justify-content: center;
  background: #FFFFFF;
  transition: opacity 220ms ease-out;
}
/* Mesmo ícone e tamanho da splash que o Chrome (Android) e o iPhone mostram antes desta,
   para a passagem entre as duas não se notar */
#boot-splash img { width: 240px; height: 240px; }
#boot-splash.hidden { opacity: 0; pointer-events: none; }
`;

// Se a app não arrancar em 12 s (ex.: rede muito lenta), mostra uma mensagem com "Tentar de novo"
const bootSplashScript = `
setTimeout(function () {
  var el = document.getElementById('boot-splash');
  if (!el || el.classList.contains('hidden')) return;
  var msg = document.createElement('p');
  msg.style.cssText = 'position:absolute;bottom:15%;left:24px;right:24px;text-align:center;font:500 16px system-ui,-apple-system,sans-serif;color:#5A6472';
  msg.innerHTML = 'A ligação está lenta. <a href="" style="color:#1565C0;font-weight:600">Tentar de novo</a>';
  el.appendChild(msg);
}, 12000);
`;

// Funções recentes que a navegação e as animações usam e que faltam no Safari antes do iOS 16
// (iPads mais antigos). Carregam antes da app; nos browsers recentes não fazem nada.
const legacyPolyfills = `
(function () {
  var A = Array.prototype;
  function def(obj, name, fn) {
    if (!obj[name]) Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true });
  }
  def(A, 'at', function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i]; });
  def(A, 'findLast', function (fn, self) { for (var i = this.length - 1; i >= 0; i--) if (fn.call(self, this[i], i, this)) return this[i]; });
  def(A, 'findLastIndex', function (fn, self) { for (var i = this.length - 1; i >= 0; i--) if (fn.call(self, this[i], i, this)) return i; return -1; });
  def(A, 'toReversed', function () { return A.slice.call(this).reverse(); });
  def(A, 'toSorted', function (cmp) { return A.slice.call(this).sort(cmp); });
  def(A, 'toSpliced', function () { var c = A.slice.call(this); A.splice.apply(c, arguments); return c; });
  def(String.prototype, 'at', function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this.charAt(i) || undefined; });
  def(Object, 'hasOwn', function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); });
  if (typeof structuredClone !== 'function') {
    // Só para objectos simples (é o que as animações copiam)
    window.structuredClone = function (v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); };
  }
})();
`;

// Só em produção: em desenvolvimento a cache do service worker esconderia as alterações
const registerServiceWorker = `
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').catch(function (error) {
      console.warn('Falha ao registar o service worker:', error);
    });
  });
}`;

export default function Root({ children }: PropsWithChildren) {
  // Desde o Expo Router 58, os scripts/estilos da app chegam por aqui e têm de ser renderizados
  const { htmlAttributes, bodyAttributes, headNodes, bodyNodes } = useServerDocumentContext();

  return (
    <html lang="pt" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"
        />
        <meta
          name="description"
          content="Controla as tuas compras no supermercado, compara preços e respeita o teu orçamento."
        />

        {/* PWA */}
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#FFFFFF" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#0E1116" media="(prefers-color-scheme: dark)" />
        <link rel="icon" type="image/png" sizes="192x192" href="/icons/icon-192.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Confere" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        {IOS_STARTUP_IMAGES.map(([w, h, dw, dh, dpr]) => (
          <link
            key={`${w}x${h}`}
            rel="apple-touch-startup-image"
            href={`/splash/iphone-${w}x${h}.png`}
            media={`(device-width: ${dw}px) and (device-height: ${dh}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`}
          />
        ))}
        <link rel="preload" as="image" href="/splash/logo.png" />

        {/* Desactiva o scroll do body para o comportamento ficar igual ao nativo */}
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: bootSplashCss }} />
        <script dangerouslySetInnerHTML={{ __html: legacyPolyfills }} />

        {process.env.NODE_ENV === 'production' && (
          <script dangerouslySetInnerHTML={{ __html: registerServiceWorker }} />
        )}
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        <div id="boot-splash" aria-hidden="true">
          <img src="/splash/logo.png" alt="" />
        </div>
        <script dangerouslySetInnerHTML={{ __html: bootSplashScript }} />
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
