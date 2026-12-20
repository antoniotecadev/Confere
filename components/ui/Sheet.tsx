import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';
import { IconButton } from './IconButton';

interface SheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  /** Botões fixos no fundo da folha (ex.: "Guardar"). */
  footer?: ReactNode;
  /** Tocar fora / arrastar não fecha (ex.: formulários a meio). */
  dismissable?: boolean;
  scrollable?: boolean;
}

/**
 * Folha que sobe do fundo do ecrã: o padrão para formulários curtos, escolhas e confirmações.
 * Respeita a área segura (indicador home do iPhone) e o teclado.
 */
export function Sheet({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  dismissable = true,
  scrollable = true,
}: SheetProps) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);

  if (visible && !mounted) setMounted(true);

  useEffect(() => {
    if (visible) {
      Animated.timing(progress, {
        toValue: 1,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    } else if (mounted) {
      Animated.timing(progress, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start(({ finished }) => finished && setMounted(false));
    }
  }, [mounted, progress, visible]);

  if (!mounted) return null;

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [height * 0.6, 0] });
  const Body = scrollable ? ScrollView : View;

  return (
    <Modal transparent visible animationType="none" onRequestClose={dismissable ? onClose : undefined} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: progress }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={dismissable ? onClose : undefined}
            accessibilityRole="button"
            accessibilityLabel="Fechar"
          />
        </Animated.View>

        <Animated.View
          style={[styles.panel, { maxHeight: height - insets.top - 24, transform: [{ translateY }] }]}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          {(title || dismissable) && (
            <View style={styles.header}>
              <View style={styles.headerText}>
                {title && (
                  <Text style={styles.title} accessibilityRole="header">
                    {title}
                  </Text>
                )}
                {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
              </View>
              {dismissable && <IconButton icon="close" label="Fechar" onPress={onClose} variant="tinted" size={20} />}
            </View>
          )}

          <Body
            style={styles.body}
            contentContainerStyle={scrollable ? styles.bodyContent : undefined}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </Body>

          {footer && <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>{footer}</View>}
          {!footer && <View style={{ height: Math.max(insets.bottom, 16) }} />}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { backgroundColor: t.colors.overlay },
    panel: {
      backgroundColor: t.colors.surface,
      borderTopLeftRadius: t.radius.xl,
      borderTopRightRadius: t.radius.xl,
      width: '100%',
      maxWidth: 640,
      alignSelf: 'center',
      ...t.shadow.raised,
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 5,
      borderRadius: 3,
      backgroundColor: t.colors.border,
      marginTop: t.space.xs,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.space.sm,
      paddingHorizontal: t.space.lg,
      paddingTop: t.space.sm,
      paddingBottom: t.space.xs,
    },
    headerText: { flex: 1, paddingTop: t.space.xs },
    title: { ...t.type.subtitle, color: t.colors.text },
    subtitle: { ...t.type.footnote, color: t.colors.textMuted, marginTop: 2 },
    body: { flexGrow: 0 },
    bodyContent: { paddingHorizontal: t.space.lg, paddingBottom: t.space.md },
    footer: {
      paddingHorizontal: t.space.lg,
      paddingTop: t.space.sm,
      gap: t.space.xs,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.colors.divider,
    },
  });
