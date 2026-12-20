import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';

interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** Bloco cinzento a pulsar no lugar do conteúdo que ainda está a carregar (evita o ecrã vazio). */
export function Skeleton({ width = '100%', height = 16, radius = 6, style }: SkeletonProps) {
  const styles = useThemedStyles(makeStyles);
  const [opacity] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.45, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return <Animated.View style={[styles.block, { width, height, borderRadius: radius, opacity }, style]} />;
}

/** Lista de linhas falsas com o formato de <ListItem /> (ícone + 2 linhas de texto + valor). */
export function SkeletonList({ rows = 4 }: { rows?: number }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.list} accessibilityLabel="A carregar" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={[styles.row, index < rows - 1 && styles.divider]}>
          <Skeleton width={36} height={36} radius={18} />
          <View style={styles.texts}>
            <Skeleton width="60%" height={16} />
            <Skeleton width="35%" height={13} />
          </View>
          <Skeleton width={64} height={16} />
        </View>
      ))}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    block: { backgroundColor: t.colors.skeleton },
    list: { backgroundColor: t.colors.surface, borderRadius: t.radius.lg, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm, padding: t.space.md, minHeight: 56 },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.divider },
    texts: { flex: 1, gap: 6 },
  });
