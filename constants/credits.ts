/**
 * "Carregar compras": o único sítio com o preço e os limites (app, painel admin e Worker).
 * As regras do Firebase (firebase/database.rules.json) têm o preço e os limites escritos:
 * se mudares aqui, muda também lá.
 *
 * 1 compra = 1 ida ao supermercado = 1 carrinho. Gasta-se ao pôr o 1.º produto num carrinho
 * novo, e o carrinho fica aberto durante 24 h.
 */
import { formatKz } from '@/utils/price';

/** Preço de 1 compra, em Kz. */
export const PRICE_PER_PURCHASE = 100;
/** Mínimo de compras num carregamento. */
export const MIN_PURCHASES = 10;
/** Máximo num carregamento (apanha enganos como 1000 em vez de 10). */
export const MAX_PURCHASES = 500;
/** Compras grátis para começar (uma vez por ID da app). */
export const FREE_PURCHASES = 3;
/** Depois do 1.º produto, a compra fica aberta este tempo; depois passa para o histórico. */
export const PURCHASE_OPEN_MS = 24 * 60 * 60 * 1000;
/** A partir daqui (inclusive) a app avisa que o saldo está a acabar. */
export const LOW_BALANCE = 2;
/** Atalhos no ecrã de carregar. */
export const QUICK_AMOUNTS = [10, 20, 30, 50] as const;

export const priceOf = (purchases: number) => purchases * PRICE_PER_PURCHASE;

/** "1 compra" / "12 compras". */
export const purchasesLabel = (count: number) => `${count} ${count === 1 ? 'compra' : 'compras'}`;

/** "20 compras (2 000 Kz)". */
export const purchasesWithPrice = (count: number) => `${purchasesLabel(count)} (${formatKz(priceOf(count))})`;

/** Ajusta a quantidade escolhida aos limites (inteiro entre o mínimo e o máximo). */
export function clampPurchases(value: number): number {
  if (!Number.isFinite(value)) return MIN_PURCHASES;
  return Math.min(MAX_PURCHASES, Math.max(MIN_PURCHASES, Math.round(value)));
}
