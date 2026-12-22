import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';

/** Arrastar mais do que isto (fracção da largura) apaga ao largar. */
const DELETE_AT = 0.33;
/** Ou um gesto rápido para a esquerda, mesmo curto. */
const FLICK_SPEED = 0.8;
const NATIVE_DRIVER = Platform.OS !== 'web';

/**
 * Arrastar a linha para a esquerda apaga-a (com "Desfazer" no aviso, feito por quem usa).
 * É só um atalho: a forma normal de apagar continua noutro sítio.
 *
 * Usa o PanResponder do React Native, que funciona igual no telemóvel e no browser
 * (dedo ou rato). O arrasto só começa quando o gesto é claramente horizontal, para não
 * atrapalhar o deslizar da lista.
 */
export function SwipeToDelete({
  children,
  onDelete,
  label,
}: {
  children: ReactNode;
  /** Devolve `false` se não apagou (ex.: sem acesso): a linha volta ao sítio. */
  onDelete: () => Promise<boolean> | boolean;
  /** Nome do que se apaga, para o leitor de ecrã ("Apagar Arroz"). */
  label: string;
}) {
  const styles = useThemedStyles(makeStyles);
  const [translateX] = useState(() => new Animated.Value(0));
  const [dragging, setDragging] = useState(false);
  // Valores que o gesto lê quando acontece (o gesto é criado uma só vez): a largura da linha
  // e sempre a versão mais recente de onDelete
  const onDeleteRef = useRef(onDelete);
  useEffect(() => {
    onDeleteRef.current = onDelete;
  });
  const widthRef = useRef(0);

  const responder = useMemo(() => {
    const animate = (toValue: number, slide = false) =>
      new Promise<void>((resolve) =>
        (slide
          ? Animated.timing(translateX, { toValue, duration: 160, useNativeDriver: NATIVE_DRIVER })
          : Animated.spring(translateX, { toValue, useNativeDriver: NATIVE_DRIVER, bounciness: 0, speed: 20 })
        ).start(() => resolve()),
      );
    const isHorizontal = (dx: number, dy: number) => Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.5;

    // Os refs só são lidos dentro dos callbacks do gesto, nunca durante o render (falso alarme do lint)
    // eslint-disable-next-line react-hooks/refs
    return PanResponder.create({
      // Capture: ganha mesmo quando o toque começou num botão da linha
      onMoveShouldSetPanResponderCapture: (_, g) => isHorizontal(g.dx, g.dy) && g.dx < 0,
      onMoveShouldSetPanResponder: (_, g) => isHorizontal(g.dx, g.dy) && g.dx < 0,
      onPanResponderGrant: () => setDragging(true),
      onPanResponderMove: (_, g) => translateX.setValue(Math.min(0, g.dx)),
      // Depois de começar, a lista não rouba o gesto
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: async (_, g) => {
        setDragging(false);
        const width = widthRef.current;
        if (g.dx < -width * DELETE_AT || (g.vx < -FLICK_SPEED && g.dx < -40)) {
          await animate(-width, true);
          // Sem apagar (ex.: sem acesso Premium): a linha volta ao sítio
          if (!(await onDeleteRef.current())) await animate(0);
        } else {
          await animate(0);
        }
      },
      onPanResponderTerminate: () => {
        setDragging(false);
        void animate(0);
      },
    });
  }, [translateX]);

  // O fundo vermelho só aparece à medida que a linha sai
  const reveal = translateX.interpolate({ inputRange: [-80, -20, 0], outputRange: [1, 0.4, 0], extrapolate: 'clamp' });

  return (
    <View
      onLayout={(event) => (widthRef.current = event.nativeEvent.layout.width)}
      accessibilityActions={[{ name: 'delete', label: `Apagar ${label}` }]}
      onAccessibilityAction={(event) => event.nativeEvent.actionName === 'delete' && void onDelete()}
    >
      <Animated.View style={[styles.behind, { opacity: reveal }]} pointerEvents="none">
        <Ionicons name="trash-outline" size={22} color="#FFFFFF" />
        <Text style={styles.behindText}>Apagar</Text>
      </Animated.View>
      <Animated.View
        {...responder.panHandlers}
        style={[WEB_PAN_Y, dragging && WEB_NO_SELECT, { transform: [{ translateX }] }]}
      >
        {children}
      </Animated.View>
    </View>
  );
}

// No browser: o deslizar vertical continua a ser da página; o horizontal vem para aqui
const WEB_PAN_Y = (Platform.OS === 'web' ? { touchAction: 'pan-y' } : {}) as unknown as ViewStyle;
const WEB_NO_SELECT = (Platform.OS === 'web' ? { userSelect: 'none', cursor: 'grabbing' } : {}) as unknown as ViewStyle;

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    behind: {
      ...StyleSheet.absoluteFill,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: t.space.xs,
      paddingHorizontal: t.space.lg,
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.danger,
    },
    behindText: { ...t.type.bodyStrong, color: '#FFFFFF' },
  });
