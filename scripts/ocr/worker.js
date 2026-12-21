/* Leitura de etiquetas no browser (PWA): PaddleOCR (PP-OCRv6 tiny) com ONNX Runtime em WebAssembly.
 *
 * Corre num Web Worker para a câmara e o ecrã não engasgarem. É empacotado por
 * scripts/build-ocr.mjs para public/ocr/<versão>/worker.js; não passa pelo Metro.
 *
 * Os ficheiros pesados (motor WASM e modelos, ~21 MB) são descarregados só da primeira vez
 * que a pessoa abre a câmara e ficam guardados na cache "confere-ocr": depois disso a leitura
 * funciona sem internet.
 *
 * Mensagens recebidas:  { type: 'load' } · { type: 'read', id, bitmap }
 * Mensagens enviadas:   { type: 'progress', loaded, total } · { type: 'ready' }
 *                       { type: 'failed', message, offline } · { type: 'result', id, blocks, ms }
 *                       { type: 'readError', id, message }
 */
// O ESLint não consegue ler as exportações do onnxruntime-web (só tem .mjs empacotados)
/* eslint-disable import/namespace */
import * as ort from 'onnxruntime-web';
import { PaddleOcrService } from 'ppu-paddle-ocr/web';

const CACHE = 'confere-ocr';
const BASE = new URL('./', self.location.href);
/** Fotos maiores do que isto são reduzidas: a etiqueta recortada não precisa de mais. */
const MAX_SIDE = 1280;

let service = null;
let loading = null;

/** Lê um ficheiro da cache ou da rede (com progresso) e guarda-o para a próxima vez. */
async function getFile(cache, name, onBytes) {
  const url = new URL(name, BASE).href;
  const cached = await cache.match(url);
  if (cached) {
    const buffer = await cached.arrayBuffer();
    onBytes(buffer.byteLength);
    return buffer;
  }
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status} em ${name}`);
  const chunks = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    onBytes(value.byteLength);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  await cache.put(url, new Response(bytes, { headers: { 'content-type': response.headers.get('content-type') || '' } }));
  return bytes.buffer;
}

/** Apaga da cache os ficheiros de versões antigas do leitor. */
async function cleanOldVersions(cache) {
  for (const request of await cache.keys()) {
    if (!request.url.startsWith(BASE.href)) await cache.delete(request);
  }
}

async function load() {
  const manifest = await (await fetch(new URL('files.json', BASE).href, { cache: 'no-cache' }).catch(() => null))?.json?.();
  const cache = await caches.open(CACHE);
  // Sem rede e sem manifesto: tenta só com o que já está guardado
  const files = manifest?.files ?? [];
  const total = files.reduce((sum, file) => sum + file.bytes, 0);
  let loaded = 0;
  let lastReport = 0;
  const onBytes = (n) => {
    loaded += n;
    const now = Date.now();
    if (now - lastReport > 150 || loaded >= total) {
      lastReport = now;
      self.postMessage({ type: 'progress', loaded, total });
    }
  };

  const [wasm, detection, recognition, dictionary] = await Promise.all(
    ['ort-wasm-simd-threaded.wasm', 'det.ort', 'rec.ort', 'dict.txt'].map((name) => getFile(cache, name, onBytes))
  );
  // O próprio worker e a lista também ficam guardados: sem rede, o service worker serve-os daqui
  await Promise.all(
    ['worker.js', 'files.json'].map(async (name) => {
      const url = new URL(name, BASE).href;
      if (!(await cache.match(url))) await cache.add(url).catch(() => {});
    })
  );
  cleanOldVersions(cache).catch(() => {});

  // Tudo local: o motor não vai buscar nada à internet. O ppu-paddle-ocr aponta wasmPaths para
  // a CDN jsDelivr; sem wasmPaths o ONNX Runtime usa o código de arranque que vem neste ficheiro
  ort.env.wasm.wasmPaths = undefined;
  ort.env.wasm.wasmBinary = wasm;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;

  const ocr = new PaddleOcrService({
    model: { detection, recognition, charactersDictionary: dictionary },
    session: { executionProviders: ['wasm'], graphOptimizationLevel: 'all' },
    processing: { engine: 'canvas-native' },
  });
  await ocr.initialize();
  service = ocr;
}

async function read(id, bitmap) {
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const started = performance.now();
  const result = await service.recognize(canvas, { flatten: true });
  const blocks = result.results.map((item) => ({
    text: item.text,
    x: item.box.x / scale,
    y: item.box.y / scale,
    width: item.box.width / scale,
    height: item.box.height / scale,
    confidence: item.confidence,
  }));
  self.postMessage({ type: 'result', id, blocks, ms: Math.round(performance.now() - started) });
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    loading ??= load().catch((error) => {
      loading = null;
      throw error;
    });
    try {
      await loading;
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({
        type: 'failed',
        message: String(error?.message || error),
        offline: self.navigator.onLine === false || error instanceof TypeError,
      });
    }
    return;
  }
  if (data.type === 'read') {
    try {
      if (!service) throw new Error('O leitor ainda não está pronto');
      await read(data.id, data.bitmap);
    } catch (error) {
      self.postMessage({ type: 'readError', id: data.id, message: String(error?.message || error) });
    }
  }
  if (data.type === 'debug') {
    self.postMessage({ type: 'debug', resources: performance.getEntriesByType('resource').map((entry) => entry.name) });
  }
};
