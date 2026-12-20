import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import type { VoiceInput } from '@/hooks/use-voice-input';

interface VoiceButtonProps {
  voice: VoiceInput;
  /** Diz ao leitor de ecrã o que se vai ditar, ex. "preço". */
  label?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/** Botão de microfone: toca para falar, toca outra vez para parar. Não aparece se não houver voz. */
export function VoiceButton({ voice, label = 'texto', size = 48, style }: VoiceButtonProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!voice.listening) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, voice.listening]);

  if (!voice.available) return null;

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.6] });
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0] });

  return (
    <Pressable
      onPress={voice.toggle}
      accessibilityRole="button"
      accessibilityLabel={voice.listening ? 'Parar de ouvir' : `Ditar ${label} por voz`}
      accessibilityState={{ selected: voice.listening }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.button,
        { width: size, height: size, borderRadius: size / 2 },
        voice.listening ? styles.listening : styles.idle,
        pressed && styles.pressed,
        style,
      ]}
    >
      {voice.listening && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.ring,
            { borderRadius: size / 2, opacity: ringOpacity, transform: [{ scale: ringScale }] },
          ]}
        />
      )}
      <Ionicons
        name={voice.listening ? 'stop' : 'mic'}
        size={Math.round(size * 0.46)}
        color={voice.listening ? theme.colors.onPrimary : theme.colors.primary}
      />
    </Pressable>
  );
}

/** Linha de estado por baixo do campo: "A ouvir… «dois mil»" ou a mensagem de erro. */
export function VoiceStatus({ voice }: { voice: VoiceInput }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();

  if (voice.error) {
    return (
      <View style={styles.status} accessibilityLiveRegion="polite">
        <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
        <Text style={[styles.statusText, styles.errorText]}>{voice.error}</Text>
      </View>
    );
  }
  if (!voice.listening) return null;
  return (
    <View style={styles.status} accessibilityLiveRegion="polite">
      <View style={styles.dot} />
      <Text style={styles.statusText} numberOfLines={2}>
        {voice.transcript ? `«${voice.transcript}»` : 'A ouvir… fala agora'}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    button: { alignItems: 'center', justifyContent: 'center' },
    idle: { backgroundColor: t.colors.primarySoft },
    listening: { backgroundColor: t.colors.danger },
    pressed: { opacity: 0.8 },
    ring: { backgroundColor: t.colors.danger },
    status: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.xs,
      marginTop: t.space.xs,
    },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: t.colors.danger },
    statusText: { ...t.type.footnote, color: t.colors.textMuted, flex: 1 },
    errorText: { color: t.colors.danger },
  });
