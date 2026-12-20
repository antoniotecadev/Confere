import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

export interface TextFieldProps extends Omit<TextInputProps, 'style'> {
  label?: string;
  /** Texto de ajuda por baixo do campo. */
  helper?: string;
  /** Erro de validação (mostrado por baixo, a vermelho), em vez de um alerta. */
  error?: string | null;
  /** `money`: teclado numérico, valor em destaque e "Kz" no fim. */
  variant?: 'text' | 'money';
  icon?: IconName;
  /** Elemento à direita, dentro do campo (ex.: <VoiceButton />). */
  accessory?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}

/**
 * Campo de texto com rótulo, ajuda e erro. Letra de 17 px (o iOS não faz zoom ao tocar) e
 * área de toque com toda a altura do campo.
 */
export function TextField({
  label,
  helper,
  error,
  variant = 'text',
  icon,
  accessory,
  containerStyle,
  onFocus,
  onBlur,
  editable = true,
  ref,
  ...inputProps
}: TextFieldProps) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [focused, setFocused] = useState(false);
  const money = variant === 'money';

  return (
    <View style={[styles.container, containerStyle]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View
        style={[
          styles.field,
          focused && styles.fieldFocused,
          !!error && styles.fieldError,
          !editable && styles.fieldDisabled,
        ]}
      >
        {icon ? <Ionicons name={icon} size={20} color={theme.colors.textSubtle} /> : null}
        <TextInput
          ref={ref}
          {...inputProps}
          editable={editable}
          accessibilityLabel={inputProps.accessibilityLabel ?? label}
          placeholderTextColor={theme.colors.textSubtle}
          selectionColor={theme.colors.primary}
          // O valor em letra grande; o placeholder fica em letra normal para caber em ecrãs estreitos
          style={[styles.input, money && !!inputProps.value && styles.moneyInput]}
          {...(money && {
            keyboardType: 'decimal-pad' as const,
            inputMode: 'decimal' as const,
          })}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
        />
        {/* "Kz" só com valor: sem valor, o placeholder ("Preço") cabe em campos estreitos */}
        {money && !!inputProps.value ? <Text style={styles.unit}>Kz</Text> : null}
        {accessory}
      </View>
      {error ? (
        <View style={styles.messageRow} accessibilityLiveRegion="polite">
          <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
          <Text style={[styles.message, styles.errorText]}>{error}</Text>
        </View>
      ) : helper ? (
        <Text style={styles.message}>{helper}</Text>
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    container: { gap: 6 },
    label: { ...t.type.caption, fontSize: 15, fontWeight: '600', color: t.colors.text },
    field: {
      minHeight: t.size.input,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.xs,
      paddingLeft: t.space.md,
      paddingRight: t.space.xxs,
      borderRadius: t.radius.md,
      borderWidth: 1.5,
      borderColor: t.colors.border,
      backgroundColor: t.colors.surface,
    },
    fieldFocused: { borderColor: t.colors.primary },
    fieldError: { borderColor: t.colors.danger },
    fieldDisabled: { backgroundColor: t.colors.surfaceMuted },
    input: {
      flex: 1,
      // Na web o <input> tem largura mínima própria e empurrava o microfone para fora do campo
      minWidth: 0,
      width: 0,
      alignSelf: 'stretch',
      ...t.type.body,
      color: t.colors.text,
      paddingVertical: t.space.sm,
      paddingRight: t.space.sm,
      // Na web, o contorno do browser duplicava a borda de foco
      outlineStyle: 'none',
    } as never,
    moneyInput: { ...t.type.subtitle, fontVariant: ['tabular-nums'] },
    unit: { ...t.type.bodyStrong, color: t.colors.textMuted, paddingRight: t.space.sm, flexShrink: 0 },
    messageRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    message: { ...t.type.caption, color: t.colors.textMuted },
    errorText: { color: t.colors.danger },
  });
