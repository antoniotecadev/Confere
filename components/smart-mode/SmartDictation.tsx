import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { isIOSWeb } from '@/utils/browser';

import { SMART } from './palette';

/**
 * Ditar com o microfone do teclado (funciona sem internet: o teclado reconhece a voz no próprio
 * telemóvel; o browser não).
 *
 * A pessoa toca no 🎤 do teclado e fala. Quando pára (~1,5 s sem texto novo), a frase é registada e
 * o campo fica limpo para a seguinte, com o teclado ainda aberto.
 *
 * O ditado escreve palavras inteiras de cada vez; quem escreve à mão acrescenta uma letra de cada
 * vez. Por isso só se regista sozinho depois de texto ditado: a escrever à mão, regista-se com ↵
 * (para uma pausa a meio de uma palavra não registar "arr").
 */

/** Pausa no ditado que conta como "acabei a frase". */
const PAUSE_MS = 1500;

interface SmartDictationProps {
  onPhrase: (text: string) => void;
  /** Há internet: mostrar o botão para voltar a usar a voz do Confere. */
  canUseVoice: boolean;
  onUseVoice: () => void;
}

export function SmartDictation({ onPhrase, canUseVoice, onUseVoice }: SmartDictationProps) {
  const [value, setValue] = useState('');
  const valueRef = useRef('');
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** O teclado ainda está a compor (texto provisório do ditado). */
  const composing = useRef(false);
  const dictated = useRef(false);
  const onPhraseRef = useRef(onPhrase);
  useEffect(() => {
    onPhraseRef.current = onPhrase;
  });

  const clearTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  const commit = () => {
    clearTimer();
    const text = valueRef.current.trim();
    if (!text) return;
    valueRef.current = '';
    dictated.current = false;
    setValue('');
    onPhraseRef.current(text);
  };

  const schedule = () => {
    clearTimer();
    if (!dictated.current) return;
    timer.current = setTimeout(() => {
      // Ainda a compor: esperar mais um pouco
      if (composing.current) schedule();
      else commit();
    }, PAUSE_MS);
  };

  // Na web, o teclado avisa quando o texto ditado ainda é provisório
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const element = input.current as unknown as HTMLElement | null;
    if (!element?.addEventListener) return;
    const start = () => {
      composing.current = true;
    };
    const end = () => {
      composing.current = false;
    };
    element.addEventListener('compositionstart', start);
    element.addEventListener('compositionend', end);
    return () => {
      element.removeEventListener('compositionstart', start);
      element.removeEventListener('compositionend', end);
    };
  }, []);

  useEffect(() => clearTimer, []);

  const onChange = (next: string) => {
    const added = next.length - valueRef.current.length;
    valueRef.current = next;
    setValue(next);
    // Várias letras de uma vez = ditado (ou colar); uma letra = a escrever à mão
    if (added >= 2) dictated.current = true;
    else if (added === 1) dictated.current = false;
    schedule();
  };

  const keyboardMic = isIOSWeb() ? 'no microfone, em baixo no teclado,' : 'no microfone do teclado';

  return (
    <Animated.View entering={FadeInDown.duration(220)} style={styles.box}>
      <View style={styles.titleRow}>
        <Ionicons name="cloud-offline-outline" size={16} color={SMART.textMuted} />
        <Text style={styles.title}>Ditar com o teclado · funciona sem internet</Text>
      </View>
      <View style={styles.row}>
        <TextInput
          ref={input}
          value={value}
          onChangeText={onChange}
          onSubmitEditing={commit}
          placeholder="Toca aqui e usa o 🎤"
          placeholderTextColor={SMART.textFaint}
          accessibilityLabel="Ditar com o teclado. Toca no microfone do teclado e diz o produto e o preço"
          returnKeyType="send"
          submitBehavior="submit"
          autoCapitalize="sentences"
          autoCorrect={false}
          autoFocus
          style={[styles.input, NO_OUTLINE]}
          testID="smart-dictation-input"
        />
        <Pressable
          onPress={commit}
          accessibilityRole="button"
          accessibilityLabel="Registar"
          style={({ pressed }) => [styles.send, pressed && styles.pressed]}
        >
          <Ionicons name="arrow-up" size={22} color="#03122B" />
        </Pressable>
      </View>
      <Text style={styles.help}>
        Toca {keyboardMic} e diz, por exemplo, «arroz 2500». Regista sozinho quando paras de falar.
      </Text>
      {canUseVoice ? (
        <Pressable
          onPress={onUseVoice}
          accessibilityRole="button"
          style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        >
          <Ionicons name="mic-outline" size={18} color={SMART.accent} />
          <Text style={styles.backText}>Voltar à voz do Confere</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

/** Na web o browser desenha um contorno ao seleccionar; o campo já tem borda própria. */
const NO_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none' } : {}) as TextStyle;

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  box: { marginHorizontal: 16, gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: SMART.textMuted, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
    paddingHorizontal: 16,
    borderRadius: 16,
    fontSize: 19,
    color: SMART.text,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: SMART.accent,
  },
  send: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SMART.accent,
  },
  help: { fontSize: 13, lineHeight: 18, color: SMART.textMuted },
  back: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  backText: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: SMART.accent },
});
