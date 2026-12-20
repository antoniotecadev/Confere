/**
 * Cores do modo inteligente: fundo escuro translúcido em tema claro e escuro,
 * para o agente brilhar e o ecrã parecer "outro modo". Contrastes ≥ 4.5:1 sobre o fundo.
 */
export const SMART = {
  backdrop: 'rgba(3, 8, 22, 0.94)',
  card: 'rgba(255, 255, 255, 0.06)',
  cardBorder: 'rgba(255, 255, 255, 0.08)',
  highlight: 'rgba(56, 189, 248, 0.16)',
  button: 'rgba(255, 255, 255, 0.10)',
  buttonPressed: 'rgba(255, 255, 255, 0.18)',
  panel: '#0D1629',
  text: '#F8FAFC',
  textMuted: '#A5B4CB',
  textFaint: '#7C8BA3',
  accent: '#38BDF8',
  success: '#4ADE80',
  warning: '#FBBF24',
  danger: '#F87171',
  dangerSoft: 'rgba(248, 113, 113, 0.14)',
  live: '#EF4444',
} as const;
