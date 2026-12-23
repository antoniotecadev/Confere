/**
 * Foto do comprovativo de um carregamento: comprimida no telemóvel (~150–300 KB) e enviada ao
 * servidor das notificações (Cloudflare Worker), que a guarda 180 dias e avisa o administrador.
 * O admin vê-a no painel; deixa de ser preciso enviá-la pelo WhatsApp.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { PUSH_SERVER_URL } from '@/constants/push';
import { withTimeout } from '@/services/network';

/** Lado maior da foto enviada: chega para ler um talão ou um ecrã do Multicaixa Express. */
const MAX_SIDE = 1400;
/** Limite do servidor (600 KB): fica-se abaixo, com margem. */
const MAX_BYTES = 450 * 1024;
const UPLOAD_TIMEOUT_MS = 30000;

export interface PreparedReceipt {
  /** JPEG em base64 (sem o prefixo `data:`). */
  base64: string;
  /** Para pré-visualizar. */
  uri: string;
  bytes: number;
}

const base64Bytes = (base64: string) => Math.floor((base64.length * 3) / 4);

/** Reduz e comprime a foto até ficar abaixo do limite. */
export async function prepareReceipt(uri: string, width?: number, height?: number): Promise<PreparedReceipt> {
  const longest = Math.max(width ?? 0, height ?? 0);
  let side = longest > MAX_SIDE || !longest ? MAX_SIDE : longest;
  let quality = 0.6;
  for (let attempt = 0; attempt < 5; attempt++) {
    const context = ImageManipulator.manipulate(uri);
    if (longest > side || !longest) {
      context.resize((width ?? 0) >= (height ?? 0) ? { width: side } : { height: side });
    }
    const image = await context.renderAsync();
    const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality, base64: true });
    const base64 = (result.base64 ?? '').replace(/^data:image\/\w+;base64,/, '');
    const bytes = base64Bytes(base64);
    if (base64 && bytes <= MAX_BYTES) return { base64, uri: result.uri, bytes };
    side = Math.round(side * 0.8);
    quality = Math.max(0.35, quality - 0.1);
  }
  throw new Error('Não foi possível reduzir a foto do comprovativo.');
}

/**
 * Avisa o servidor do carregamento novo e envia a foto (se houver). O servidor só a aceita se o
 * pagamento existir e estiver por validar. Devolve `false` se não conseguiu (a pessoa pode tentar
 * de novo ou falar connosco).
 */
export async function uploadReceipt(userId: string, paymentId: string, receipt: PreparedReceipt | null): Promise<boolean> {
  try {
    const response = await withTimeout(
      fetch(`${PUSH_SERVER_URL}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, paymentId, ...(receipt ? { image: receipt.base64 } : null) }),
      }),
      UPLOAD_TIMEOUT_MS,
      'enviar comprovativo'
    );
    return response.ok;
  } catch (error) {
    console.warn('[Comprovativo] Falhou o envio:', error);
    return false;
  }
}

/** Painel admin: a foto de um pagamento (data URI), ou null se não houver. */
export async function fetchReceiptImage(idToken: string, paymentId: string): Promise<string | null> {
  const response = await withTimeout(
    fetch(`${PUSH_SERVER_URL}/receipt?paymentId=${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    }),
    UPLOAD_TIMEOUT_MS,
    'foto do comprovativo'
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Servidor respondeu ${response.status}`);
  const body = (await response.json()) as { image?: string };
  return body.image ?? null;
}
