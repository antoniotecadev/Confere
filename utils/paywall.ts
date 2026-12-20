import { PremiumService } from '@/services/PremiumService';

/** Estado global da folha "O teu teste terminou" (mostrada pelo <PaywallHost /> no layout raiz). */
let visible = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function subscribePaywall(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isPaywallVisible = () => visible;

export function showPaywall() {
  visible = true;
  emit();
}

export function hidePaywall() {
  visible = false;
  emit();
}

/**
 * Chamar antes de criar/editar carrinhos ou produtos:
 * `if (!(await requireEditAccess())) return;`
 *
 * Usa o acesso já calculado (instantâneo). Se estiver expirado, mostra logo a folha do Premium e
 * confirma no servidor em segundo plano (a pessoa pode ter pago entretanto): se o acesso voltar,
 * a folha fecha-se sozinha e basta tocar outra vez.
 */
export async function requireEditAccess(): Promise<boolean> {
  const cached = PremiumService.peekAccess() ?? (await PremiumService.getAccess({ refresh: false }));
  if (cached.canEdit) return true;

  showPaywall();
  PremiumService.getAccess()
    .then((fresh) => {
      if (fresh.canEdit) hidePaywall();
    })
    .catch(() => {});
  return false;
}
