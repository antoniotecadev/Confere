/**
 * Planos Premium: o único sítio com os preços (ecrã Premium, painel de administração e envio do pagamento).
 * Para mudar um preço, muda só `price`; o preço riscado, o valor por mês e a poupança são calculados.
 */

import { formatKz } from '@/utils/price';

/** Preço do plano de 1 mês, em Kz: base para o preço riscado e a poupança dos outros planos. */
export const MONTHLY_PRICE = 750;

interface PlanDefinition {
  id: 'monthly' | '3months' | '6months' | 'annual';
  label: string;
  months: number;
  durationDays: number;
  price: number;
  badge: string | null;
  highlight: boolean;
}

const DEFINITIONS: PlanDefinition[] = [
  { id: 'monthly', label: '1 mês', months: 1, durationDays: 30, price: MONTHLY_PRICE, badge: null, highlight: false },
  { id: '3months', label: '3 meses', months: 3, durationDays: 90, price: 2000, badge: null, highlight: false },
  { id: '6months', label: '6 meses', months: 6, durationDays: 180, price: 3750, badge: 'Popular', highlight: true },
  { id: 'annual', label: '1 ano', months: 12, durationDays: 365, price: 6000, badge: 'Melhor valor', highlight: false },
];

export interface Plan extends PlanDefinition {
  /** Quanto custaria a pagar mês a mês (aparece riscado quando há desconto). */
  originalPrice: number;
  pricePerMonth: number;
  /** Desconto em relação a pagar mês a mês, em % inteiros. */
  discountPercent: number;
  /** Ex.: "Poupas 250 Kz" ou "1 mês grátis". */
  savingNote: string | null;
}

export const PLANS: Plan[] = DEFINITIONS.map((plan) => {
  const originalPrice = MONTHLY_PRICE * plan.months;
  const saving = originalPrice - plan.price;
  const freeMonths = saving / MONTHLY_PRICE;
  const discountPercent = Math.round((saving / originalPrice) * 100);
  const savingNote =
    saving <= 0
      ? null
      : Number.isInteger(freeMonths) && freeMonths >= 1
        ? `${freeMonths} ${freeMonths === 1 ? 'mês grátis' : 'meses grátis'}`
        : `Poupas ${formatKz(saving)}`;
  return {
    ...plan,
    // Sem destaque próprio, o desconto aparece como selo (ex.: "-11%")
    badge: plan.badge ?? (discountPercent > 0 ? `-${discountPercent}%` : null),
    originalPrice,
    pricePerMonth: Math.round(plan.price / plan.months),
    discountPercent,
    savingNote,
  };
});

export const DEFAULT_PLAN = PLANS[0];
