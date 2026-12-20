import { useMemo } from 'react';

import { themes, type Theme } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

export function useTheme(): Theme {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return themes[scheme];
}

/**
 * Estilos dependentes do tema, memorizados por modo (claro/escuro).
 * Uso: `const styles = useThemedStyles(makeStyles);` com
 * `const makeStyles = (t: Theme) => StyleSheet.create({...})` definido fora do componente.
 */
export function useThemedStyles<T>(factory: (theme: Theme) => T): T {
  const theme = useTheme();
  return useMemo(() => factory(theme), [factory, theme]);
}
