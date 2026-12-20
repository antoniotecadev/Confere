import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, View, type PressableProps, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

/** O que o agente está a fazer — muda a cor e o movimento. */
export type OrbMood =
  /** Microfone desligado, à espera de um toque. */
  | 'ready'
  | 'idle'
  | 'listening'
  | 'hearing'
  | 'thinking'
  | 'success'
  | 'error'
  | 'speaking'
  | 'paused'
  | 'blocked'
  /** Dedo no botão, a gravar (como no WhatsApp). */
  | 'recording';

interface AgentOrbProps {
  mood: OrbMood;
  size: number;
  /** Muda a cada palavra ouvida: o núcleo "reage" à voz. */
  pulseKey?: string;
  /** Segurar e falar: pressionar começa, soltar termina. */
  onPressIn?: () => void;
  onPressOut?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
}

const GRADIENTS: Record<'active' | 'success' | 'error' | 'off' | 'recording', readonly [string, string, string]> = {
  recording: ['#FCA5A5', '#EF4444', '#991B1B'],
  active: ['#7DD3FC', '#2563EB', '#1E3A8A'],
  success: ['#86EFAC', '#16A34A', '#14532D'],
  error: ['#FCA5A5', '#DC2626', '#7F1D1D'],
  off: ['#CBD5E1', '#64748B', '#334155'],
};

const RING_COUNT = 3;

/**
 * O agente: um núcleo de vidro azul que respira, ondas que se espalham quando ouve,
 * um arco que roda quando pensa e barras quando fala. Leve: só transformações e opacidade.
 */
export function AgentOrb({ mood, size, pulseKey, onPressIn, onPressOut, accessibilityLabel, accessibilityHint }: AgentOrbProps) {
  const reduceMotion = useReducedMotion();
  const breathe = useSharedValue(1);
  const bump = useSharedValue(1);
  const spin = useSharedValue(0);
  const shake = useSharedValue(0);
  const flash = useSharedValue(0);
  const rings = [useSharedValue(0), useSharedValue(0), useSharedValue(0)];
  const bars = [useSharedValue(0.3), useSharedValue(0.3), useSharedValue(0.3), useSharedValue(0.3), useSharedValue(0.3)];

  const active = mood !== 'paused' && mood !== 'blocked';
  const listening = mood === 'listening' || mood === 'hearing' || mood === 'idle' || mood === 'recording';
  const recording = mood === 'recording';
  const held = useSharedValue(1);
  useEffect(() => {
    held.value = withTiming(recording ? 1.14 : 1, { duration: reduceMotion ? 0 : 140 });
  }, [held, recording, reduceMotion]);

  // Respiração do núcleo e ondas
  useEffect(() => {
    if (reduceMotion || !active) {
      cancelAnimation(breathe);
      breathe.value = withTiming(1, { duration: 300 });
      rings.forEach((ring) => {
        cancelAnimation(ring);
        ring.value = withTiming(0, { duration: 300 });
      });
      return;
    }
    const fast = mood === 'hearing' || mood === 'recording';
    breathe.value = withRepeat(
      withTiming(fast ? 1.07 : 1.04, { duration: fast ? 700 : 1800, easing: Easing.inOut(Easing.sin) }),
      -1,
      true
    );
    rings.forEach((ring, i) => {
      cancelAnimation(ring);
      ring.value = 0;
      if (!listening) return;
      const duration = fast ? 1300 : 2600;
      ring.value = withDelay(
        (i * duration) / RING_COUNT,
        withRepeat(withTiming(1, { duration, easing: Easing.out(Easing.quad) }), -1, false)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood, reduceMotion, active, listening]);

  // A cada palavra ouvida, o núcleo dá um pequeno salto
  useEffect(() => {
    if (reduceMotion || !pulseKey) return;
    bump.value = withSequence(withTiming(1.1, { duration: 90 }), withTiming(1, { duration: 260 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulseKey, reduceMotion]);

  // Pensar: arco a rodar · Sucesso: brilho · Erro: abanar · Falar: barras
  useEffect(() => {
    cancelAnimation(spin);
    if (mood === 'thinking' && !reduceMotion) {
      spin.value = 0;
      spin.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1, false);
    } else {
      spin.value = 0;
    }
    if (mood === 'success') {
      flash.value = withSequence(withTiming(1, { duration: 120 }), withDelay(500, withTiming(0, { duration: 500 })));
    }
    if (mood === 'error' && !reduceMotion) {
      shake.value = withSequence(
        withTiming(-9, { duration: 50 }),
        withTiming(9, { duration: 70 }),
        withTiming(-6, { duration: 70 }),
        withTiming(6, { duration: 70 }),
        withTiming(0, { duration: 60 })
      );
    }
    bars.forEach((bar, i) => {
      cancelAnimation(bar);
      if (mood === 'speaking' && !reduceMotion) {
        bar.value = withRepeat(
          withSequence(
            withTiming(0.35 + ((i * 37) % 60) / 100, { duration: 180 + i * 45 }),
            withTiming(0.25, { duration: 160 + i * 30 })
          ),
          -1,
          true
        );
      } else {
        bar.value = withTiming(0.3, { duration: 200 });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mood, reduceMotion]);

  const coreStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }, { scale: breathe.value * bump.value * held.value }],
  }));
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  const arcStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }], opacity: mood === 'thinking' ? 1 : 0 }));
  const ringStyles = rings.map((ring) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useAnimatedStyle(() => ({
      opacity: (1 - ring.value) * 0.55,
      transform: [{ scale: 1 + ring.value * 0.75 }],
    }))
  );
  const barStyles = bars.map((bar) =>
    // eslint-disable-next-line react-hooks/rules-of-hooks
    useAnimatedStyle(() => ({ transform: [{ scaleY: bar.value }] }))
  );

  const palette = recording ? 'recording' : mood === 'success' ? 'success' : mood === 'error' ? 'error' : active ? 'active' : 'off';
  const core = size * 0.62;
  const icon =
    mood === 'ready' || recording
      ? 'mic'
      : mood === 'paused' || mood === 'blocked'
        ? 'mic-off'
      : mood === 'success'
        ? 'checkmark'
        : mood === 'error'
          ? 'help'
          : null;

  return (
    <Pressable
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      {...HOLD_PRESS}
      // Mexer um pouco o dedo não pode parar a gravação
      pressRetentionOffset={{ top: 400, bottom: 400, left: 400, right: 400 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={[styles.box, NO_SELECT, { width: size, height: size }]}
      hitSlop={12}
    >
      {ringStyles.map((style, i) => (
        <Animated.View
          key={i}
          pointerEvents="none"
          style={[
            styles.ring,
            {
              width: core,
              height: core,
              borderRadius: core / 2,
              borderColor: recording ? '#F87171' : active ? '#60A5FA' : '#94A3B8',
            },
            style,
          ]}
        />
      ))}
      <Animated.View
        pointerEvents="none"
        style={[styles.arc, { width: core + 18, height: core + 18, borderRadius: (core + 18) / 2 }, arcStyle]}
      />
      <Animated.View
        style={[
          styles.core,
          {
            width: core,
            height: core,
            borderRadius: core / 2,
            boxShadow: recording
              ? `0 0 ${Math.round(size * 0.32)}px rgba(239, 68, 68, 0.6)`
              : active
                ? `0 0 ${Math.round(size * 0.28)}px rgba(56, 189, 248, 0.55)`
                : 'none',
          },
          coreStyle,
        ]}
      >
        <LinearGradient
          colors={GRADIENTS[palette]}
          start={{ x: 0.2, y: 0.1 }}
          end={{ x: 0.85, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Animated.View style={[StyleSheet.absoluteFill, styles.flash, flashStyle]} />
        {/* Brilho de vidro */}
        <View
          style={[
            styles.gloss,
            { width: core * 0.55, height: core * 0.3, borderRadius: core * 0.3, top: core * 0.1, left: core * 0.14 },
          ]}
        />
        {mood === 'speaking' ? (
          <View style={styles.bars}>
            {barStyles.map((style, i) => (
              <Animated.View key={i} style={[styles.bar, { height: core * 0.42 }, style]} />
            ))}
          </View>
        ) : icon ? (
          <Ionicons name={icon} size={core * 0.36} color="#FFFFFF" />
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/**
 * Para botões de "tocar ou segurar":
 * - começa logo no toque (na web o atraso por omissão é 50 ms: um toque rápido nunca começava, e o
 *   iPhone só liga o microfone dentro do próprio toque);
 * - `onLongPress` vazio: sem ele, no Chrome do Android o toque longo abre o menu do sistema e
 *   "solta" o botão a meio.
 */
export const HOLD_PRESS = {
  onLongPress: () => {},
  unstable_pressDelay: 0,
  delayPressIn: 0,
} as Partial<PressableProps>;

/** Segurar no browser: sem seleccionar texto, sem menu de "copiar" e sem deslocar a página. */
export const NO_SELECT: ViewStyle =
  Platform.OS === 'web'
    ? ({ userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', touchAction: 'none' } as unknown as ViewStyle)
    : {};

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 2 },
  arc: {
    position: 'absolute',
    borderWidth: 3,
    borderColor: 'transparent',
    borderTopColor: '#7DD3FC',
    borderRightColor: 'rgba(125, 211, 252, 0.35)',
  },
  core: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  flash: { backgroundColor: 'rgba(255, 255, 255, 0.45)' },
  gloss: { position: 'absolute', backgroundColor: 'rgba(255, 255, 255, 0.28)', transform: [{ rotate: '-20deg' }] },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  bar: { width: 6, borderRadius: 3, backgroundColor: 'rgba(255, 255, 255, 0.92)' },
});
