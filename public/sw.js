/* Service worker do PWA Confere.
 *
 * Na instalação guarda toda a app (lista injetada por scripts/sw-precache.js no build), por isso
 * abre rápido e funciona offline logo depois de instalada.
 *
 * Estratégias:
 *  - Páginas (navegação): rede primeiro (para receber atualizações); sem rede, usa a cópia guardada.
 *  - /_expo/static/*: ficheiros com hash no nome, nunca mudam → cache primeiro.
 *  - Restantes ficheiros do site: cache primeiro e atualização em segundo plano.
 *  - Pedidos a outros domínios (Firebase, etc.) não passam pela cache.
 *  - /ocr/*: o leitor de etiquetas guarda os seus ficheiros na cache "confere-ocr", que fica
 *    entre versões da app (são ~21 MB). Aqui só se lê dessa cache (o nome da pasta muda a cada
 *    versão do leitor, por isso o que lá está nunca fica desatualizado).
 */
const BUILD_VERSION = '__BUILD_VERSION__';
const CACHE = `confere-${BUILD_VERSION}`;
const OCR_CACHE = 'confere-ocr';
const PRECACHE_URLS = /*__PRECACHE_URLS__*/ ['/', '/manifest.json'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Guarda um ficheiro, com novas tentativas (o alojamento pode responder 429 se pedirmos muito de uma vez). */
async function precacheOne(cache, url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (response.ok) return cache.put(url, response);
      if (response.status !== 429 && response.status < 500) return; // não existe: não vale a pena insistir
    } catch {
      // sem rede: tenta outra vez
    }
    await sleep(500 * 2 ** attempt);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // Poucos pedidos de cada vez; um ficheiro que falhe não impede os outros de ficarem guardados
      const queue = [...PRECACHE_URLS];
      const worker = async () => {
        while (queue.length) await precacheOne(cache, queue.shift());
      };
      await Promise.all(Array.from({ length: 4 }, worker));
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key.startsWith('confere-') && key !== CACHE && key !== OCR_CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      cache.put(request, response.clone());
      return response;
    }
    // Páginas com parâmetros (/carrinho/123) ou endereços antigos que o alojamento não conhece:
    // a página inicial carrega a mesma app e o router mostra o ecrã certo a partir do endereço
    if (response.status === 404) return (await cache.match('/')) || response;
    // Alojamento sobrecarregado (429) ou com falha (5xx): a cópia guardada é melhor do que a página de erro
    if (response.status === 429 || response.status >= 500) {
      return (await cache.match(request, { ignoreSearch: true })) || (await cache.match('/')) || response;
    }
    return response;
  } catch {
    // Sem rede: a página pedida, se estiver guardada; senão a página inicial, que carrega a mesma app
    // e o router mostra o ecrã certo a partir do URL
    const url = new URL(request.url);
    return (
      (await cache.match(request, { ignoreSearch: true })) ||
      (await cache.match(url.pathname.replace(/\/$/, '') || '/')) ||
      (await cache.match('/')) ||
      (await caches.match('/', { ignoreSearch: true })) ||
      Response.error()
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached || Response.error());
  return cached || network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/ocr/')) {
    event.respondWith(
      caches
        .open(OCR_CACHE)
        .then((cache) => cache.match(request))
        .then((cached) => cached || fetch(request))
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
  } else if (url.pathname.startsWith('/_expo/static/')) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(staleWhileRevalidate(request));
  }
});
