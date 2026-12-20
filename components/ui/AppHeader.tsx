import type { Href } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';
import { goBackOr, ROUTES } from '@/utils/routes';
import { IconButton } from './IconButton';

interface AppHeaderProps {
  title: string;
  subtitle?: string;
  /**
   * Botão voltar: `true` volta ao ecrã anterior (ou ao Início se a página foi aberta directamente),
   * uma função faz outra coisa (ex.: pedir confirmação antes de sair).
   */
  back?: boolean | (() => void);
  /** Para onde vai o "voltar" quando não há ecrã anterior. */
  backFallback?: Href;
  /** Acções à direita (normalmente 1 ou 2 <IconButton />). */
  actions?: ReactNode;
  /** Título grande por baixo da barra (ecrãs principais). Com `false`, título centrado e compacto. */
  large?: boolean;
  /** Conteúdo extra por baixo do título (ex.: pesquisa, segmentos). */
  children?: ReactNode;
}

/** Cabeçalho de ecrã: trata a área do notch, botão voltar com 44 px e título legível. */
export function AppHeader({
  title,
  subtitle,
  back,
  backFallback = ROUTES.home as Href,
  actions,
  large = !back,
  children,
}: AppHeaderProps) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const onBack = typeof back === 'function' ? back : () => goBackOr(backFallback);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Ecrãs principais sem botões: o título grande fica logo no topo, sem uma linha vazia por cima */}
      {large && !back && !actions ? (
        <View style={styles.topSpace} />
      ) : (
        <View style={styles.bar}>
          <View style={styles.side}>
            {back ? <IconButton icon="chevron-back" label="Voltar" onPress={onBack} size={26} /> : null}
          </View>
          {!large ? (
            <Text style={styles.compactTitle} numberOfLines={1} accessibilityRole="header">
              {title}
            </Text>
          ) : (
            <View style={styles.spacer} />
          )}
          <View style={[styles.side, styles.actions]}>{actions}</View>
        </View>
      )}

      {large ? (
        <View style={styles.largeBlock}>
          <Text style={styles.largeTitle} accessibilityRole="header" numberOfLines={2}>
            {title}
          </Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      ) : subtitle ? (
        <Text style={[styles.subtitle, styles.compactSubtitle]} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}

      {children ? <View style={styles.extra}>{children}</View> : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    container: {
      backgroundColor: t.colors.background,
      paddingHorizontal: t.space.xs,
      paddingBottom: t.space.xs,
    },
    bar: {
      minHeight: t.size.touch + 8,
      flexDirection: 'row',
      alignItems: 'center',
    },
    side: {
      minWidth: t.size.touch * 2,
      flexDirection: 'row',
      alignItems: 'center',
    },
    actions: { justifyContent: 'flex-end' },
    spacer: { flex: 1 },
    topSpace: { height: t.space.md },
    compactTitle: {
      ...t.type.bodyStrong,
      flex: 1,
      textAlign: 'center',
      color: t.colors.text,
    },
    compactSubtitle: { textAlign: 'center', marginTop: -6 },
    largeBlock: { paddingHorizontal: t.space.xs, gap: 2 },
    largeTitle: { ...t.type.largeTitle, color: t.colors.text },
    subtitle: { ...t.type.footnote, color: t.colors.textMuted },
    extra: { paddingHorizontal: t.space.xs, paddingTop: t.space.sm },
  });
