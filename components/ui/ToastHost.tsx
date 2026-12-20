import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';
import { getToast, hideToast, subscribeToast, type Toast } from '@/utils/toast';

const ICONS: Record<Toast['tone'], 'information-circle' | 'checkmark-circle' | 'alert-circle'> = {
  default: 'information-circle',
  success: 'checkmark-circle',
  danger: 'alert-circle',
};

/**
 * Mostra o toast actual no topo do ecrã (por baixo da barra de estado), longe da barra de separadores
 * e dos botões fixos no fundo. Montado uma vez em app/_layout.tsx.
 */
export function ToastHost() {
  const toast = useSyncExternalStore(subscribeToast, getToast, () => null);
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const [progress] = useState(() => new Animated.Value(0));
  // Mantém o último toast visível durante a animação de saída
  const [shown, setShown] = useState<Toast | null>(toast);
  if (toast && toast !== shown) setShown(toast);

  useEffect(() => {
    if (!toast) {
      Animated.timing(progress, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setShown(null));
      return;
    }
    progress.setValue(0);
    Animated.spring(progress, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
    const timer = setTimeout(() => hideToast(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [progress, toast]);

  if (!shown) return null;

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] });

  return (
    <View pointerEvents="box-none" style={[styles.wrapper, { top: insets.top + 8 }]}>
      <Animated.View
        style={[styles.toast, styles[shown.tone], { opacity: progress, transform: [{ translateY }] }]}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
      >
        <Ionicons name={ICONS[shown.tone]} size={22} color="#FFFFFF" />
        <Text style={styles.message} numberOfLines={3}>
          {shown.message}
        </Text>
        {shown.action ? (
          <Pressable
            onPress={() => {
              hideToast(shown.id);
              shown.action?.onPress();
            }}
            accessibilityRole="button"
            hitSlop={6}
            style={({ pressed }) => [styles.action, pressed && styles.actionPressed]}
          >
            <Text style={[styles.actionText, shown.tone !== 'default' && styles.actionTextOnColor]}>
              {shown.action.label}
            </Text>
          </Pressable>
        ) : null}
      </Animated.View>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    wrapper: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: t.space.md, zIndex: 1000 },
    toast: {
      width: '100%',
      maxWidth: 520,
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      paddingLeft: t.space.md,
      paddingRight: t.space.xs,
      paddingVertical: t.space.xs,
      borderRadius: t.radius.md,
      boxShadow: '0px 6px 20px rgba(0, 0, 0, 0.25)',
    },
    // Fundos escuros com texto branco: legíveis em cima de qualquer ecrã, claro ou escuro
    default: { backgroundColor: '#1F2630' },
    success: { backgroundColor: '#1E6B2A' },
    danger: { backgroundColor: '#B3261E' },
    message: { ...t.type.footnote, flex: 1, color: '#FFFFFF', fontWeight: '500' },
    action: { minHeight: t.size.touch, justifyContent: 'center', paddingHorizontal: t.space.sm, borderRadius: t.radius.sm },
    actionPressed: { backgroundColor: 'rgba(255, 255, 255, 0.14)' },
    actionText: { ...t.type.footnote, fontWeight: '700', color: '#9CC7FF' },
    actionTextOnColor: { color: '#FFFFFF', textDecorationLine: 'underline' },
  });
