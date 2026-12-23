/**
 * Uma compra = um carrinho. Gasta-se ao pôr o 1.º produto e fica aberta durante 24 h; depois
 * o carrinho passa a histórico (só para ver). Uma compra a decorrer nunca é bloqueada.
 */
import { LOW_BALANCE, PURCHASE_OPEN_MS, purchasesLabel } from '@/constants/credits';
import { PremiumService, type Access } from '@/services/PremiumService';
import type { Cart } from '@/utils/carts-storage';
import { trustedNow } from '@/utils/clock';
import { showPaywall } from '@/utils/paywall';
import { showToast } from '@/utils/toast';

/**
 * Quando a compra deste carrinho começou. Carrinhos de versões anteriores (sem `chargedAt`):
 * se já têm produtos, conta a data de criação.
 */
export function chargedAtOf(cart: Pick<Cart, 'chargedAt' | 'date' | 'items'>): number | null {
  if (typeof cart.chargedAt === 'number') return cart.chargedAt;
  if (!cart.items.length) return null;
  const created = Date.parse(cart.date);
  return Number.isFinite(created) ? created : 0;
}

/** A compra fechou (passaram 24 h desde o 1.º produto). Com o antigo plano ilimitado, nunca fecha. */
export function isPurchaseClosed(cart: Pick<Cart, 'chargedAt' | 'date' | 'items'>, access: Access | null, now = trustedNow()) {
  if (access?.mode === 'unlimited') return false;
  const chargedAt = chargedAtOf(cart);
  return chargedAt !== null && now - chargedAt >= PURCHASE_OPEN_MS;
}

/** Quando fecha a compra deste carrinho (null se ainda não começou). */
export function purchaseClosesAt(cart: Pick<Cart, 'chargedAt' | 'date' | 'items'>): number | null {
  const chargedAt = chargedAtOf(cart);
  return chargedAt === null ? null : chargedAt + PURCHASE_OPEN_MS;
}

async function currentAccess(): Promise<Access> {
  return PremiumService.peekAccess() ?? (await PremiumService.getAccess({ refresh: false }));
}

/** Antes de uma compra nova, se o servidor não foi consultado há mais disto, confirma primeiro. */
const STALE_BEFORE_NEW_MS = 6 * 60 * 60 * 1000;
/** ...mas sem fazer esperar mais do que isto. */
const STALE_WAIT_MS = 4000;

/** Conta suspensa: mostra o motivo (e confirma no servidor, pode ter sido reactivada). */
function blockSuspended() {
  showPaywall('suspended');
  void PremiumService.getAccess().catch(() => {});
}

/** Se o saldo acabou, mostra a folha e confirma no servidor em segundo plano (pode ter sido carregado). */
function blockNoBalance() {
  showPaywall('empty');
  void PremiumService.getAccess().catch(() => {});
}

/**
 * Antes de criar um carrinho novo: tem de haver saldo (a compra só se gasta no 1.º produto).
 * `if (!(await requireNewPurchase())) return;`
 */
export async function requireNewPurchase(): Promise<boolean> {
  const access = await PremiumService.refreshIfStale(STALE_BEFORE_NEW_MS, STALE_WAIT_MS);
  if (access.suspended) {
    blockSuspended();
    return false;
  }
  if (access.canStart) return true;
  blockNoBalance();
  return false;
}

/**
 * Antes de mexer num carrinho: se a compra já começou e está aberta, deixa sempre; se fechou,
 * explica que é histórico; se ainda não começou, tem de haver saldo.
 */
export async function requireCartEdit(cart: Cart | null | undefined): Promise<boolean> {
  if (!cart) return false;
  const access = await currentAccess();
  if (access.suspended) {
    blockSuspended();
    return false;
  }
  if (access.mode === 'unlimited') return true;
  if (chargedAtOf(cart) !== null) {
    if (!isPurchaseClosed(cart, access)) return true;
    showPaywall('closed');
    return false;
  }
  if (access.canStart) return true;
  blockNoBalance();
  return false;
}

export type ChargeResult = { status: 'ok'; cart: Cart } | { status: 'charged'; cart: Cart; remaining: number } | { status: 'blocked' };

/**
 * Chamar ao guardar um carrinho (`before` como estava, `next` como vai ficar): se a compra ainda
 * não começou e passa a ter produtos, gasta 1 compra e marca o carrinho. Mostra o aviso ("Compra iniciada… ficam 2") — quem chama não precisa de outro.
 */
export async function chargeOnFirstProduct(before: Cart, next: Cart): Promise<ChargeResult> {
  // Conta o carrinho como estava antes: com produtos e sem `chargedAt` é de uma versão anterior
  if (!next.items.length || chargedAtOf(before) !== null) return { status: 'ok', cart: next };
  const { ok, access } = await PremiumService.chargeCart(next.id, next.supermarket);
  if (!ok) {
    if (access.suspended) blockSuspended();
    else blockNoBalance();
    return { status: 'blocked' };
  }
  const cart = { ...next, chargedAt: trustedNow() };
  if (access.mode === 'credits') showChargeNotice(access.remaining);
  return { status: 'charged', cart, remaining: access.remaining };
}

/** Texto do aviso ao começar uma compra. */
export function chargeNotice(remaining: number): string {
  if (remaining === 0) return 'Compra iniciada. Era a tua última compra: carrega mais para a próxima ida ao supermercado.';
  if (remaining <= LOW_BALANCE) return `Compra iniciada. Atenção: só te ${remaining === 1 ? 'fica' : 'ficam'} ${purchasesLabel(remaining)}.`;
  return `Compra iniciada: usaste 1 compra, ${remaining === 1 ? 'fica' : 'ficam'} ${purchasesLabel(remaining)}.`;
}

function showChargeNotice(remaining: number) {
  showToast(chargeNotice(remaining), { tone: remaining <= LOW_BALANCE ? 'danger' : 'success', duration: 4500 });
}
