/**
 * Leitura de etiquetas no telemóvel (app nativa): ML Kit, já incluído na app.
 * A versão do browser está em label-ocr.web.ts, com a mesma interface.
 * No Expo Go o ML Kit não existe: a câmara de etiquetas não aparece.
 */
import { IN_EXPO_GO } from './expo-go';

import type { TextBlock } from './label-parser';

export type LabelCrop = {
  view: { width: number; height: number };
  box: { x: number; y: number; width: number; height: number };
};

export type ReaderProgress = { loaded: number; total: number };

export class ReaderError extends Error {
  constructor(
    message: string,
    readonly offline = false,
  ) {
    super(message);
  }
}

export const LABEL_OCR_AVAILABLE = !IN_EXPO_GO;

/** No telemóvel o ML Kit já vem com a app: não há nada a preparar. */
export function isLabelReaderReady(): boolean {
  return true;
}

export async function prepareLabelReader(_onProgress?: (progress: ReaderProgress) => void): Promise<void> {}

/** Lê o texto da foto, linha a linha (o ML Kit junta várias linhas num bloco). */
export async function readTextBlocks(uri: string, _crop?: LabelCrop): Promise<TextBlock[]> {
  // Carregado só aqui: importar o módulo no arranque fechava a app no Expo Go
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { recognizeText } = require('rn-mlkit-ocr') as typeof import('rn-mlkit-ocr');
  const result = await recognizeText(uri, 'latin');
  return (result?.blocks ?? []).flatMap((block) =>
    (block.lines?.length ? block.lines : [block]).map((line) => ({ text: line.text, ...line.frame })),
  );
}
