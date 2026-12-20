import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * HTML raiz da versão web (só é usado na renderização estática, nunca no Android/iOS).
 * Liga o manifest do PWA e regista o service worker (public/sw.js).
 */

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
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />
        <meta name="description" content="Controla as tuas compras no supermercado, compara preços e respeita o teu orçamento." />

        {/* PWA */}
        <link rel="manifest" href="/manifest.json" />
        <meta name="theme-color" content="#2196F3" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Confere" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />

        {/* Desativa o scroll do body para o comportamento ficar igual ao nativo */}
        <ScrollViewStyleReset />

        {process.env.NODE_ENV === 'production' && (
          <script dangerouslySetInnerHTML={{ __html: registerServiceWorker }} />
        )}
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
