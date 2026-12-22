/**
 * Leitura de etiquetas no browser (PWA): o PaddleOCR corre num Web Worker
 * (public/ocr/<versão>/worker.js, gerado por scripts/build-ocr.mjs).
 *
 * Da primeira vez descarrega ~21 MB (motor e modelo; menos pela rede, comprimido) e guarda
 * tudo no telemóvel; depois lê etiquetas sem internet.
 */
import type { TextBlock } from './label-parser';

/** Pasta dos ficheiros do leitor. Sobe a versão junto com VERSION em scripts/build-ocr.mjs. */
const OCR_BASE = '/ocr/1/';

export type LabelCrop = {
  /** Tamanho da pré-visualização da câmara no ecrã. */
  view: { width: number; height: number };
  /** Zona da mira dentro da pré-visualização (mesmas unidades). */
  box: { x: number; y: number; width: number; height: number };
};

export type ReaderProgress = { loaded: number; total: number };

/**
 * O motor de leitura (onnxruntime-web) só existe com WebAssembly SIMD: Safari 16.4+, Chrome 91+.
 * Sem isto (ex.: iPad com iPadOS 16.2) o botão da câmara nem aparece, em vez de falhar depois.
 */
function hasWasmSimd(): boolean {
  try {
    // Módulo mínimo com uma instrução SIMD (i8x16.splat + i8x16.popcnt), como no wasm-feature-detect
    return WebAssembly.validate(
      new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])
    );
  } catch {
    return false;
  }
}

export const LABEL_OCR_AVAILABLE =
  typeof window !== 'undefined' &&
  typeof Worker === 'function' &&
  typeof WebAssembly === 'object' &&
  hasWasmSimd() &&
  typeof OffscreenCanvas === 'function' &&
  typeof createImageBitmap === 'function' &&
  typeof caches === 'object' &&
  !!navigator.mediaDevices?.getUserMedia;

type WorkerMessage =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'failed'; message: string; offline: boolean }
  | { type: 'result'; id: number; blocks: TextBlock[]; ms: number }
  | { type: 'readError'; id: number; message: string };

export class ReaderError extends Error {
  constructor(
    message: string,
    readonly offline = false,
  ) {
    super(message);
  }
}

let worker: Worker | null = null;
let ready: Promise<void> | null = null;
let isReady = false;
let failLoading: ((error: Error) => void) | null = null;
let nextId = 0;
const pending = new Map<number, { resolve: (blocks: TextBlock[]) => void; reject: (error: Error) => void }>();
const progressListeners = new Set<(progress: ReaderProgress) => void>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(`${OCR_BASE}worker.js`, { type: 'module' });
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerMessage>) => {
    if (data.type === 'progress') progressListeners.forEach((listener) => listener(data));
    if (data.type === 'result' || data.type === 'readError') {
      const request = pending.get(data.id);
      pending.delete(data.id);
      if (data.type === 'result') request?.resolve(data.blocks);
      else request?.reject(new ReaderError(data.message));
    }
  });
  worker.addEventListener('error', () => {
    // O worker não arrancou (ficheiro em falta, browser antigo): recomeça na próxima tentativa
    pending.forEach((request) => request.reject(new ReaderError('O leitor parou')));
    pending.clear();
    // O browser não diz porque falhou: se nem a lista de ficheiros responde, é falta de rede
    const fail = failLoading;
    fetch(`${OCR_BASE}files.json`, { cache: 'no-store' }).then(
      (response) => fail?.(new ReaderError('O leitor não arrancou', !response.ok && !navigator.onLine)),
      () => fail?.(new ReaderError('O leitor não arrancou', true)),
    );
    worker?.terminate();
    worker = null;
    ready = null;
    isReady = false;
  });
  return worker;
}

/** O leitor já está carregado (a câmara pode ler logo). */
export function isLabelReaderReady(): boolean {
  return isReady;
}

/**
 * Carrega o leitor: da primeira vez descarrega os ficheiros (com progresso), depois vêm da cache.
 * Pode ser chamado várias vezes: só carrega uma.
 */
export function prepareLabelReader(onProgress?: (progress: ReaderProgress) => void): Promise<void> {
  if (onProgress) progressListeners.add(onProgress);
  const done = () => {
    if (onProgress) progressListeners.delete(onProgress);
  };
  if (!ready) {
    const target = getWorker();
    ready = new Promise<void>((resolve, reject) => {
      failLoading = reject;
      const listen = ({ data }: MessageEvent<WorkerMessage>) => {
        if (data.type === 'ready') {
          target.removeEventListener('message', listen);
          isReady = true;
          failLoading = null;
          resolve();
        } else if (data.type === 'failed') {
          target.removeEventListener('message', listen);
          ready = null;
          failLoading = null;
          reject(new ReaderError(data.message, data.offline || !navigator.onLine));
        }
      };
      target.addEventListener('message', listen);
      target.postMessage({ type: 'load' });
    });
  }
  return ready.then(done, (error) => {
    done();
    throw error;
  });
}

/** Recorta da foto a zona da mira (a pré-visualização usa "cover": a foto é maior do que o ecrã). */
function cropRect(width: number, height: number, crop?: LabelCrop) {
  if (!crop || !crop.view.width || !crop.view.height) return { sx: 0, sy: 0, sw: width, sh: height };
  const scale = Math.max(crop.view.width / width, crop.view.height / height);
  const offsetX = (crop.view.width - width * scale) / 2;
  const offsetY = (crop.view.height - height * scale) / 2;
  // Margem à volta da mira: a pessoa raramente centra a etiqueta na perfeição
  const marginX = crop.box.width * 0.12;
  const marginY = crop.box.height * 0.35;
  const left = Math.max(0, (crop.box.x - marginX - offsetX) / scale);
  const top = Math.max(0, (crop.box.y - marginY - offsetY) / scale);
  const right = Math.min(width, (crop.box.x + crop.box.width + marginX - offsetX) / scale);
  const bottom = Math.min(height, (crop.box.y + crop.box.height + marginY - offsetY) / scale);
  if (right - left < 32 || bottom - top < 32) return { sx: 0, sy: 0, sw: width, sh: height };
  return { sx: Math.round(left), sy: Math.round(top), sw: Math.round(right - left), sh: Math.round(bottom - top) };
}

/** Lê o texto de uma foto (data URL ou blob URL), só na zona da mira se for indicada. */
export async function readTextBlocks(uri: string, crop?: LabelCrop): Promise<TextBlock[]> {
  await prepareLabelReader();
  const blob = await (await fetch(uri)).blob();
  const full = await createImageBitmap(blob);
  const { sx, sy, sw, sh } = cropRect(full.width, full.height, crop);
  const bitmap = sx || sy || sw !== full.width || sh !== full.height ? await createImageBitmap(full, sx, sy, sw, sh) : full;
  if (bitmap !== full) full.close();
  const id = ++nextId;
  return new Promise<TextBlock[]>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ type: 'read', id, bitmap }, [bitmap]);
  });
}
