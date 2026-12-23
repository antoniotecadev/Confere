/** Datas em português, sem depender do Intl (nem todos os motores JS dos telemóveis o têm completo). */

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MONTHS_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** "Hoje", "Ontem", "18 dez" ou "18 dez 2025" (outro ano). */
export function formatShortDate(value: string | number | Date, now = new Date()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  const base = `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? base : `${base} ${date.getFullYear()}`;
}

/** "09:05" */
export function formatTime(value: string | number | Date): string {
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** "dezembro" */
export const monthName = (date = new Date()) => MONTHS[date.getMonth()];

/** A data está no mês e ano atuais? */
export function isThisMonth(value: string | number | Date, now = new Date()): boolean {
  const date = new Date(value);
  return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
}
