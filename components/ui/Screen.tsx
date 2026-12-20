import type { ReactElement, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
  type RefreshControlProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';

interface ScreenProps {
  children: ReactNode;
  /** Cabeçalho fixo no topo (normalmente <AppHeader />, que já trata a área do notch). */
  header?: ReactNode;
  /** Barra fixa no fundo (ex.: total + botão principal). Fica acima do indicador home do iPhone. */
  footer?: ReactNode;
  /** Conteúdo com scroll. Desligar quando o ecrã tem a sua própria lista (FlatList). */
  scroll?: boolean;
  /** Margens laterais e espaço entre secções. */
  padded?: boolean;
  /** Já há uma barra inferior (separadores) a tratar a área segura de baixo. */
  insideTabs?: boolean;
  refreshControl?: ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
}

/**
 * Base de todos os ecrãs: fundo do tema, áreas seguras (notch e indicador home), teclado e
 * rodapé fixo. Sem `header`, reserva o espaço da barra de estado.
 */
export function Screen({
  children,
  header,
  footer,
  scroll = true,
  padded = true,
  insideTabs = false,
  refreshControl,
  contentStyle,
}: ScreenProps) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const bottomInset = insideTabs ? 0 : insets.bottom;

  const contentPadding = [
    padded && styles.padded,
    // Sem rodapé, o fim do conteúdo não pode ficar por baixo do indicador home
    !footer && { paddingBottom: (padded ? 24 : 0) + bottomInset },
    contentStyle,
  ];

  return (
    <View style={styles.root}>
      {header ?? <View style={{ height: insets.top }} />}
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={contentPadding}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={refreshControl}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, contentPadding]}>{children}</View>
        )}
        {footer ? <View style={[styles.footer, { paddingBottom: 12 + bottomInset }]}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: t.colors.background },
    flex: { flex: 1 },
    padded: { paddingHorizontal: t.space.md, paddingTop: t.space.xs, gap: t.space.md },
    footer: {
      paddingHorizontal: t.space.md,
      paddingTop: t.space.sm,
      backgroundColor: t.colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.colors.border,
      gap: t.space.sm,
    },
  });
