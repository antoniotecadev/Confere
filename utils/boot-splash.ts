import { Platform } from 'react-native';

/**
 * Esconde a splash em HTML (só existe na web, ver app/+html.tsx) com um fade curto.
 * No Android/iOS a splash nativa é escondida automaticamente pelo expo-router.
 */
export function hideBootSplash() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const el = document.getElementById('boot-splash');
  if (!el) return;
  el.classList.add('hidden');
  setTimeout(() => el.remove(), 300);
}
