/**
 * Mensagens curtas que desaparecem sozinhas ("Produto adicionado", "Carrinho apagado · Desfazer").
 * Substituem os `Alert` de sucesso, que obrigavam a tocar em "OK". Mostradas pelo <ToastHost />.
 */

export type ToastTone = 'default' | 'success' | 'danger';

export interface Toast {
  id: number;
  message: string;
  tone: ToastTone;
  action?: { label: string; onPress: () => void };
  duration: number;
}

let current: Toast | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function subscribeToast(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getToast = () => current;

/** Mostra uma mensagem (substitui a anterior). Com `action`, fica mais tempo para dar para tocar. */
export function showToast(
  message: string,
  options: { tone?: ToastTone; action?: Toast['action']; duration?: number } = {}
) {
  current = {
    id: nextId++,
    message,
    tone: options.tone ?? 'default',
    action: options.action,
    duration: options.duration ?? (options.action ? 5000 : 3000),
  };
  emit();
}

export function hideToast(id?: number) {
  if (!current || (id !== undefined && current.id !== id)) return;
  current = null;
  emit();
}
