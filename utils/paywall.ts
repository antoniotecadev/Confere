/**
 * Folha mostrada pelo <PaywallHost /> (layout raiz):
 *  - `empty`: sem compras disponíveis para começar uma compra nova;
 *  - `closed`: o carrinho é de uma compra que já fechou (mais de 24 h): fica só para ver;
 *  - `suspended`: a conta foi suspensa pelo admin (mostra o motivo).
 * Para saber quando mostrar, ver utils/purchase.ts.
 */
export type PaywallReason = 'empty' | 'closed' | 'suspended';

let reason: PaywallReason | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function subscribePaywall(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getPaywallReason = () => reason;

export function showPaywall(next: PaywallReason = 'empty') {
  reason = next;
  emit();
}

export function hidePaywall() {
  reason = null;
  emit();
}
