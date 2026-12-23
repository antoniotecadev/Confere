import Ionicons from '@expo/vector-icons/Ionicons';
import { useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { AppHeader, Button, Card, Chip, ListItem, Screen, SectionHeader, TextField } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { ContactService } from '@/services/ContactService';
import { UserService } from '@/services/UserService';
import { goBackOr, ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';

// `value` é o que fica guardado e aparece no painel de administração: não mudar
const SUBJECTS = [
  { value: '🔄 Transferir Premium', label: 'Mudei de telemóvel ou perdi as compras' },
  { value: '💎 Dúvida sobre Premium', label: 'Dúvida sobre as compras' },
  { value: '💳 Problema com Pagamento', label: 'Problema com o pagamento' },
  { value: '🐛 Reportar Bug', label: 'Algo não funciona' },
  { value: '💡 Sugestão', label: 'Sugestão' },
  { value: '❓ Outra Dúvida', label: 'Outra dúvida' },
];

const SUPPORT_EMAIL = 'antonioteca@hotmail.com';
const MAX_LENGTH = ContactService.getMaxMessageLength();

type Errors = { whatsapp?: string; subject?: string; message?: string };

function validate(whatsapp: string, subject: string, message: string): Errors {
  const errors: Errors = {};
  const number = whatsapp.replace(/[\s\-()]/g, '');
  if (!number) errors.whatsapp = 'Escreve o teu número de WhatsApp.';
  else if (!/^2449\d{8}$/.test(number)) errors.whatsapp = 'Número inválido. Escreve 244 seguido dos 9 dígitos.';
  if (!subject) errors.subject = 'Escolhe o assunto.';
  if (!message.trim()) errors.message = 'Escreve a tua mensagem.';
  return errors;
}

export default function ContactScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [userId, setUserId] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  // ?assunto=transferir: vem de "Tens compras noutro telemóvel?"
  const { assunto } = useLocalSearchParams<{ assunto?: string }>();
  const [subject, setSubject] = useState(assunto === 'transferir' ? SUBJECTS[0].value : '');
  const [message, setMessage] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [isSending, setIsSending] = useState(false);
  const [isOpeningWhatsApp, setIsOpeningWhatsApp] = useState(false);

  useEffect(() => {
    UserService.getUserId().then(setUserId);
  }, []);

  const checkForm = () => {
    const found = validate(whatsappNumber, subject, message);
    setErrors(found);
    return Object.keys(found).length === 0;
  };

  const handleSendMessage = async () => {
    if (!checkForm()) return;
    setIsSending(true);
    try {
      const result = await ContactService.sendContactMessage(whatsappNumber, message, subject);
      if (result.success) {
        showToast('Mensagem enviada. Vamos responder pelo WhatsApp.', { tone: 'success' });
        goBackOr(ROUTES.more as Href);
      } else {
        showToast(result.message, { tone: 'danger' });
      }
    } catch {
      showToast('Não foi possível enviar a mensagem. Tenta outra vez.', { tone: 'danger' });
    } finally {
      setIsSending(false);
    }
  };

  const handleSendToWhatsApp = async () => {
    if (isOpeningWhatsApp || !checkForm()) return;
    setIsOpeningWhatsApp(true);
    try {
      const opened = await ContactService.openWhatsAppSupport(whatsappNumber, message, subject);
      if (!opened) showToast('Não foi possível abrir o WhatsApp. Confirma se está instalado.', { tone: 'danger' });
    } catch {
      showToast('Não foi possível abrir o WhatsApp.', { tone: 'danger' });
    } finally {
      setIsOpeningWhatsApp(false);
    }
  };

  return (
    <Screen
      header={<AppHeader title="Ajuda e contacto" back backFallback={ROUTES.more as Href} />}
      footer={<Button title="Enviar mensagem" icon="send" onPress={handleSendMessage} loading={isSending} />}
    >
      <Text style={styles.intro}>Escreve-nos e respondemos pelo WhatsApp o mais depressa possível.</Text>

      <TextField
        label="O teu ID"
        value={userId}
        editable={false}
        icon="lock-closed-outline"
        helper="Este ID identifica a tua conta. Não precisas de o mudar."
      />

      <TextField
        label="O teu WhatsApp"
        placeholder="244912345678"
        value={whatsappNumber}
        onChangeText={(text) => {
          setWhatsappNumber(text);
          if (errors.whatsapp) setErrors((prev) => ({ ...prev, whatsapp: undefined }));
        }}
        keyboardType="phone-pad"
        inputMode="tel"
        autoComplete="tel"
        maxLength={12}
        icon="logo-whatsapp"
        helper="244 seguido dos 9 dígitos do teu número"
        error={errors.whatsapp}
      />

      <View style={styles.group}>
        <Text style={styles.label}>Assunto</Text>
        <View style={styles.chips}>
          {SUBJECTS.map((item) => (
            <Chip
              key={item.value}
              label={item.label}
              selected={subject === item.value}
              onPress={() => {
                setSubject(item.value);
                if (errors.subject) setErrors((prev) => ({ ...prev, subject: undefined }));
              }}
            />
          ))}
        </View>
        {errors.subject ? (
          <View style={styles.errorRow} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle" size={16} color={theme.colors.danger} />
            <Text style={styles.errorText}>{errors.subject}</Text>
          </View>
        ) : null}
      </View>

      <TextField
        label="Mensagem"
        placeholder="Explica o que se passa ou a tua dúvida"
        value={message}
        onChangeText={(text) => {
          setMessage(text);
          if (errors.message) setErrors((prev) => ({ ...prev, message: undefined }));
        }}
        multiline
        numberOfLines={6}
        textAlignVertical="top"
        maxLength={MAX_LENGTH}
        helper={`${message.length} de ${MAX_LENGTH} caracteres`}
        error={errors.message}
      />

      <SectionHeader title="Outras formas de falar connosco" />
      <Card padding="none">
        <ListItem
          icon="logo-whatsapp"
          title={isOpeningWhatsApp ? 'A abrir o WhatsApp…' : 'Enviar pelo WhatsApp'}
          subtitle="Abre o WhatsApp com esta mensagem"
          onPress={handleSendToWhatsApp}
          divider
        />
        <ListItem
          icon="mail-outline"
          title="Enviar email"
          subtitle={SUPPORT_EMAIL}
          onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
        />
      </Card>

      <View style={styles.privacy}>
        <Ionicons name="shield-checkmark-outline" size={18} color={theme.colors.success} />
        <Text style={styles.privacyText}>Só usamos os teus dados para te responder.</Text>
      </View>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    intro: { ...t.type.body, color: t.colors.textMuted },
    group: { gap: 6 },
    label: { ...t.type.caption, fontSize: 15, fontWeight: '600', color: t.colors.text },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs },
    errorRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    errorText: { ...t.type.caption, color: t.colors.danger },
    privacy: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs, justifyContent: 'center' },
    privacyText: { ...t.type.caption, color: t.colors.textMuted, flexShrink: 1 },
  });
