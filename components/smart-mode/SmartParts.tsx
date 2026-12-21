import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { formatKz } from '@/utils/price';

import { HOLD_PRESS, NO_SELECT } from './AgentOrb';
import { SMART } from './palette';

type IconName = keyof typeof Ionicons.glyphMap;

export type ReplyTone = 'info' | 'success' | 'warning' | 'error';

const TONE_COLOR: Record<ReplyTone, string> = {
  info: SMART.text,
  success: SMART.success,
  warning: SMART.warning,
  error: SMART.danger,
};

// ── Legenda: o que a pessoa diz e o que o agente responde ───────────────────

export function SmartCaption({
  interim,
  heard,
  reply,
  tone,
  onUndo,
  centered,
}: {
  interim: string;
  heard: string;
  reply: string;
  tone: ReplyTone;
  onUndo?: () => void;
  centered?: boolean;
}) {
  const align = centered ? styles.center : null;
  return (
    <View style={[styles.caption, centered && styles.captionCentered]} accessibilityLiveRegion="polite">
      {interim ? (
        <Text style={[styles.interim, align]} numberOfLines={2}>
          {interim}
        </Text>
      ) : heard ? (
        <Text style={[styles.heard, align]} numberOfLines={1}>
          «{heard}»
        </Text>
      ) : null}
      {reply ? (
        <Animated.View key={reply} entering={FadeIn.duration(180)} style={[styles.replyRow, centered && styles.replyRowCentered]}>
          <Text style={[styles.reply, { color: TONE_COLOR[tone] }, align]} numberOfLines={3}>
            {reply}
          </Text>
          {onUndo ? (
            <Pressable
              onPress={onUndo}
              accessibilityRole="button"
              accessibilityLabel="Desfazer"
              hitSlop={6}
              style={({ pressed }) => [styles.undo, pressed && styles.pressed]}
            >
              <Ionicons name="arrow-undo" size={15} color={SMART.accent} />
              <Text style={styles.undoText}>Desfazer</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      ) : null}
    </View>
  );
}

// ── Rascunho: o produto que está a ser dito, com os "campos" a encher ───────

/**
 * O produto a meio: nome já dito, falta o preço. Cada campo é também um botão de segurar:
 * segurar em "Preço" e dizer o valor nunca é confundido com um nome (e vice-versa).
 */
export function SmartDraft({
  name,
  quantity,
  price,
  listening,
  onHold,
  onRelease,
}: {
  name: string;
  quantity: number;
  price: number | null;
  /** Campo a ser ditado agora. */
  listening: 'any' | 'name' | 'price' | null;
  onHold: (field: 'name' | 'price') => void;
  onRelease: () => void;
}) {
  return (
    <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(160)} style={styles.draft}>
      <Field
        icon="cube-outline"
        label="Produto"
        value={quantity > 1 ? `${quantity} × ${name}` : name}
        active={listening === 'name'}
        onPressIn={() => onHold('name')}
        onPressOut={onRelease}
        accessibilityLabel={`Produto: ${name}. Toca ou segura e diz outro nome`}
      />
      <View style={styles.draftDivider} />
      <Field
        icon="pricetag-outline"
        label="Preço"
        value={price ? formatKz(price) : null}
        waiting
        active={listening === 'price'}
        onPressIn={() => onHold('price')}
        onPressOut={onRelease}
        accessibilityLabel="Preço em falta. Toca ou segura e diz só o preço"
      />
    </Animated.View>
  );
}

function Field({
  icon,
  label,
  value,
  waiting,
  active,
  onPressIn,
  onPressOut,
  accessibilityLabel,
}: {
  icon: IconName;
  label: string;
  value: string | null;
  waiting?: boolean;
  active?: boolean;
  onPressIn: () => void;
  onPressOut: () => void;
  accessibilityLabel: string;
}) {
  return (
    <Pressable
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      {...HOLD_PRESS}
      pressRetentionOffset={{ top: 300, bottom: 300, left: 300, right: 300 }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.field, NO_SELECT, active && styles.fieldActive, pressed && styles.pressed]}
    >
      <View style={styles.fieldLabelRow}>
        <Ionicons name={icon} size={13} color={active ? SMART.accent : SMART.textFaint} />
        <Text style={[styles.fieldLabel, active && { color: SMART.accent }]}>{label}</Text>
        <Ionicons name="mic-outline" size={13} color={active ? SMART.accent : SMART.textFaint} style={styles.fieldMic} />
      </View>
      {value ? (
        <Text style={styles.fieldValue} numberOfLines={1}>
          {value}
        </Text>
      ) : waiting ? (
        <BlinkingCursor hint={active ? 'a ouvir…' : 'toca e diz'} />
      ) : null}
    </Pressable>
  );
}

function BlinkingCursor({ hint }: { hint: string }) {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (reduceMotion) return;
    opacity.value = withRepeat(withTiming(0.15, { duration: 520 }), -1, true);
  }, [opacity, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <View style={styles.cursorRow}>
      <Text style={styles.fieldHint}>{hint}</Text>
      <Animated.View style={[styles.cursor, style]} />
    </View>
  );
}

// ── Dicas mínimas ─────────────────────────────────────────────────────────

/** `say`: é uma frase para dizer (aparece entre aspas). */
const HINTS: { icon: IconName; text: string; say?: false }[] = [
  { icon: 'mic-outline', text: 'Toca ou segura e fala', say: false },
  { icon: 'add-circle-outline', text: 'Arroz 2500' },
  { icon: 'layers-outline', text: '3 latas de atum a 800' },
  { icon: 'remove-circle-outline', text: 'Tira o arroz' },
  { icon: 'calculator-outline', text: 'Quanto está?' },
  { icon: 'arrow-undo-outline', text: 'Desfaz' },
  { icon: 'exit-outline', text: 'Terminar' },
];

export function SmartHints({ compact }: { compact?: boolean }) {
  const hints = compact ? HINTS.filter((_, i) => i !== 2 && i !== 5) : HINTS;
  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(150)}
      style={styles.hints}
      accessibilityLabel={`Podes dizer: ${hints.map((hint) => hint.text).join(', ')}`}
    >
      {hints.map((hint) => (
        <View key={hint.text} style={styles.hint}>
          <Ionicons name={hint.icon} size={14} color={SMART.textMuted} />
          <Text style={styles.hintText}>{hint.say === false ? hint.text : `«${hint.text}»`}</Text>
        </View>
      ))}
    </Animated.View>
  );
}

// ── Botão redondo do topo ──────────────────────────────────────────────────

export function TopButton({
  icon,
  label,
  onPress,
  active,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active === undefined ? undefined : { selected: active }}
      hitSlop={4}
      style={({ pressed }) => [styles.topButton, active && styles.topButtonActive, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={22} color={active ? SMART.accent : SMART.text} />
    </Pressable>
  );
}

// ── Menu escondido (⋯) ─────────────────────────────────────────────────────

export function SmartMenu({
  showHints,
  editing,
  hasItems,
  onCommand,
  onDictate,
  onToggleHints,
  onToggleEdit,
  onCheck,
  onClose,
}: {
  showHints: boolean;
  editing: boolean;
  hasItems: boolean;
  onCommand: (text: string) => void;
  /** Passar a ditar com o microfone do teclado (sem internet). Ausente se já estiver assim. */
  onDictate?: () => void;
  onToggleHints: (value: boolean) => void;
  onToggleEdit: () => void;
  onCheck: () => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const send = () => {
    const value = text.trim();
    if (!value) return;
    onCommand(value);
    setText('');
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={styles.menuScrim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Fechar menu" />
      <Animated.View entering={FadeInDown.duration(200)} style={styles.menu} accessibilityViewIsModal>
        <View style={styles.inputRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={send}
            placeholder="Escreve uma ordem"
            placeholderTextColor={SMART.textFaint}
            accessibilityLabel="Escrever uma ordem"
            returnKeyType="send"
            submitBehavior="submit"
            autoCapitalize="sentences"
            style={styles.input}
            testID="smart-command-input"
          />
          <Pressable
            onPress={send}
            accessibilityRole="button"
            accessibilityLabel="Enviar ordem"
            style={({ pressed }) => [styles.send, pressed && styles.pressed]}
            testID="smart-command-send"
          >
            <Ionicons name="arrow-up" size={22} color="#03122B" />
          </Pressable>
        </View>
        {onDictate ? <MenuRow icon="keypad-outline" label="Ditar com o teclado (sem internet)" onPress={onDictate} /> : null}
        <MenuSwitch icon="bulb-outline" label="Mostrar dicas" value={showHints} onChange={onToggleHints} />
        {hasItems ? (
          <MenuRow icon={editing ? 'checkmark' : 'create-outline'} label={editing ? 'Terminar edição' : 'Editar a lista'} onPress={onToggleEdit} />
        ) : null}
        {hasItems ? <MenuRow icon="checkmark-done" label="Terminar e conferir" onPress={onCheck} accent /> : null}
      </Animated.View>
    </View>
  );
}

function MenuRow({ icon, label, onPress, accent }: { icon: IconName; label: string; onPress: () => void; accent?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
    >
      <Ionicons name={icon} size={22} color={accent ? SMART.accent : SMART.text} />
      <Text style={[styles.menuText, accent && { color: SMART.accent }]}>{label}</Text>
    </Pressable>
  );
}

function MenuSwitch({
  icon,
  label,
  value,
  onChange,
}: {
  icon: IconName;
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
    >
      <Ionicons name={icon} size={22} color={SMART.text} />
      <Text style={styles.menuText}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: 'rgba(255,255,255,0.2)', true: SMART.accent }}
        thumbColor="#FFFFFF"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  center: { textAlign: 'center' },
  caption: { gap: 4, minHeight: 52, justifyContent: 'center' },
  captionCentered: { alignItems: 'center', paddingHorizontal: 24 },
  interim: { fontSize: 17, lineHeight: 24, fontStyle: 'italic', color: SMART.textMuted },
  heard: { fontSize: 14, lineHeight: 19, color: SMART.textFaint },
  replyRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  replyRowCentered: { justifyContent: 'center' },
  reply: { fontSize: 19, lineHeight: 25, fontWeight: '600', flexShrink: 1 },
  undo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
  },
  undoText: { fontSize: 14, fontWeight: '700', color: SMART.accent },

  draft: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginHorizontal: 16,
    padding: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.45)',
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
  },
  draftDivider: { width: 1, marginHorizontal: 12, backgroundColor: 'rgba(255, 255, 255, 0.12)' },
  field: { flex: 1, gap: 2, minHeight: 52, justifyContent: 'center', padding: 6, margin: -6, borderRadius: 12 },
  fieldActive: { backgroundColor: 'rgba(56, 189, 248, 0.14)' },
  fieldMic: { marginLeft: 'auto' },
  fieldLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  fieldLabel: { fontSize: 13, lineHeight: 18, color: SMART.textFaint },
  fieldValue: { fontSize: 18, lineHeight: 24, fontWeight: '700', color: SMART.text },
  fieldHint: { fontSize: 15, lineHeight: 24, color: SMART.textFaint },
  cursorRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cursor: { width: 2, height: 20, borderRadius: 1, backgroundColor: SMART.accent },

  hints: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, paddingHorizontal: 16 },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  hintText: { fontSize: 13, lineHeight: 18, color: SMART.textMuted },

  topButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SMART.button,
  },
  topButtonActive: { backgroundColor: 'rgba(56, 189, 248, 0.16)' },

  menuScrim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.45)' },
  menu: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 28,
    gap: 4,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    backgroundColor: SMART.panel,
    borderTopWidth: 1,
    borderColor: SMART.cardBorder,
  },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  input: {
    flex: 1,
    minHeight: 52,
    paddingHorizontal: 16,
    borderRadius: 16,
    fontSize: 17,
    color: SMART.text,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  send: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: SMART.accent,
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingHorizontal: 8, borderRadius: 14 },
  menuRowPressed: { backgroundColor: SMART.buttonPressed },
  menuText: { flex: 1, fontSize: 17, color: SMART.text },
});
