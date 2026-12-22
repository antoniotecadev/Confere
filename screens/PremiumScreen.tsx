import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, type Href } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  IconButton,
  ListItem,
  Screen,
  SectionHeader,
  SkeletonList,
} from '@/components/ui';
import { PLANS } from '@/constants/plans';
import type { Theme } from '@/constants/theme';
import { InstallAppSheet, useInstallState } from '@/components/InstallApp';
import { useAccess } from '@/hooks/use-access';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { isOnline } from '@/services/network';
import { PremiumService, type PremiumStatus } from '@/services/PremiumService';
import { UserService } from '@/services/UserService';
import { enableWebPush } from '@/services/WebPush';
import { useWebPushState } from '@/hooks/use-web-push';
import { isIOSWeb } from '@/utils/browser';
import { monthName } from '@/utils/date';
import { NO_INTERNET } from '@/utils/offline-message';
import { formatKz } from '@/utils/price';
import { ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';

type IconName = ComponentProps<typeof Ionicons>['name'];

// Pacotes de subscrição: preços em constants/plans.ts
const PACKAGES = PLANS;

const BENEFITS: { icon: IconName; text: string }[] = [
  { icon: 'close-circle-outline', text: 'Sem anúncios' },
  { icon: 'infinite-outline', text: 'Comparações e carrinhos ilimitados' },
  { icon: 'notifications-outline', text: 'Alertas de preço personalizados' },
  { icon: 'trending-up-outline', text: 'Histórico e tendências de preço' },
  { icon: 'share-social-outline', text: 'Partilha avançada pelo WhatsApp' },
  { icon: 'camera-outline', text: 'Armazenamento ilimitado' },
  { icon: 'stats-chart-outline', text: 'Estatísticas e gráficos detalhados' },
  { icon: 'cloud-upload-outline', text: 'Cópia de segurança no telemóvel ou na nuvem' },
  { icon: 'calculator-outline', text: 'Calculadora inteligente' },
  { icon: 'download-outline', text: 'Exportação de dados' },
  { icon: 'headset-outline', text: 'Apoio prioritário 24/7' },
  { icon: 'ellipsis-horizontal-outline', text: 'E muito mais' },
];

/** Formas de pagar: transferência para o número no Multicaixa Express, ou por referência. */
const PAYMENT_OPTIONS: readonly (
  | { nome: string; hint: string; numero: string }
  | { nome: string; entidade: string; referencia: string }
)[] = [
  { nome: 'Multicaixa Express', hint: 'Em «Enviar dinheiro», envia para este número.', numero: '932359808' },
  { nome: 'Unitel Money', entidade: '00930', referencia: '932359808' },
  { nome: 'PayPay África', entidade: '10116', referencia: '932359808' },
];

const SUPPORT_WHATSAPP = '244932359808';

// Acesso escondido ao painel de administração: 7 toques em 4 segundos no ícone
const SECRET_TAPS = 7;
const SECRET_WINDOW = 4000; // ms

const formatLongDate = (timestamp: number) => {
  const date = new Date(timestamp);
  return `${date.getDate()} de ${monthName(date)} de ${date.getFullYear()}`;
};

const formatLastSync = (timestamp: number) => {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);
  if (minutes < 1) return 'agora mesmo';
  if (minutes < 60) return `há ${minutes} min`;
  if (hours < 24) return `há ${hours} h`;
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
};

const receiptMessage = (plan: string, price: number, userId: string) =>
  `*Comprovativo de pagamento — Confere*\n\n` +
  `ID: ${userId}\n` +
  `Plano: ${plan}\n` +
  `Valor: ${formatKz(price)}\n` +
  `Data: ${formatLongDate(Date.now())}\n\n` +
  `_(A imagem do comprovativo segue em anexo)_`;

const EMPTY_STATUS: PremiumStatus = { isPremium: false, expiresAt: null, paymentMethod: null, status: null, lastSync: 0 };

/** Estado Premium (do servidor, ou o último guardado se não houver internet) e o ID do utilizador. */
async function loadPremium(): Promise<{ id: string | null; status: PremiumStatus | null; online: boolean }> {
  try {
    const [online, id, status] = await Promise.all([
      isOnline(),
      UserService.getUserId(),
      PremiumService.getPremiumStatus(),
    ]);
    return { id, status, online };
  } catch (error) {
    console.error('Erro ao carregar o estado Premium:', error);
    return { id: null, status: null, online: true };
  }
}

async function copyText(text: string, what: string) {
  try {
    await Clipboard.setStringAsync(text);
    showToast(`${what} copiado`, { tone: 'success' });
  } catch {
    showToast(`Não foi possível copiar ${what.toLowerCase()}.`, { tone: 'danger' });
  }
}

export default function PremiumScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const access = useAccess();
  const [premium, setPremium] = useState<PremiumStatus | null>(null);
  const [userId, setUserId] = useState('');
  const [pushState] = useWebPushState();
  const installState = useInstallState();
  const [installOpen, setInstallOpen] = useState(false);
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [selectedPackageId, setSelectedPackageId] = useState<string>('monthly');

  const secretTapCount = useRef(0);
  const secretTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleSecretTap = () => {
    secretTapCount.current += 1;

    if (secretTapTimer.current) clearTimeout(secretTapTimer.current);
    secretTapTimer.current = setTimeout(() => {
      secretTapCount.current = 0;
    }, SECRET_WINDOW);

    if (secretTapCount.current >= SECRET_TAPS) {
      secretTapCount.current = 0;
      clearTimeout(secretTapTimer.current!);
      router.push(ROUTES.adminLogin as Href);
    }
  };

  const selectedPackage = PACKAGES.find((p) => p.id === selectedPackageId) ?? PACKAGES[0];

  const loadPremiumStatus = useCallback(({ silent = false } = {}) => {
    loadPremium().then(({ id, status, online }) => {
      setPremium((current) => status ?? current ?? EMPTY_STATUS);
      if (id) setUserId(id);
      if (!online && !silent) showToast(`${NO_INTERNET} Por agora estás a ver o último estado guardado.`);
    });
  }, []);

  useEffect(() => {
    loadPremiumStatus();
  }, [loadPremiumStatus]);

  const handleSyncStatus = async () => {
    setIsSyncing(true);
    try {
      const status = await PremiumService.syncStatus();
      setPremium({ ...status, lastSync: status.lastSync || Date.now() });
      showToast('Estado actualizado', { tone: 'success' });
    } catch {
      showToast('Não foi possível actualizar. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta outra vez.', { tone: 'danger' });
    } finally {
      setIsSyncing(false);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showToast('Precisamos de acesso à câmara para tirar a foto.', { tone: 'danger' });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, quality: 0.8 });
    if (!result.canceled) setReceiptUri(result.assets[0].uri);
  };

  const pickFromGallery = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showToast('Precisamos de acesso à galeria para escolher o comprovativo.', { tone: 'danger' });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', allowsEditing: true, quality: 0.8 });
    if (!result.canceled) setReceiptUri(result.assets[0].uri);
  };

  const handleSubmitPayment = async () => {
    if (!receiptUri) return;
    setIsSubmitting(true);

    try {
      // 1. Registar no Firebase (sem URL de imagem: a imagem é entregue pelo WhatsApp)
      const result = await PremiumService.submitPayment('', selectedPackage.price, selectedPackage.durationDays);
      if (!result.success) {
        showToast(result.message || 'Não foi possível registar o pagamento.', { tone: 'danger' });
        return;
      }

      // 2. Mensagem para o WhatsApp com os detalhes do pagamento
      const waMessage = receiptMessage(selectedPackage.label, selectedPackage.price, userId || (await UserService.getUserId()));

      // 3. Abrir o WhatsApp com a mensagem já escrita
      const waUrls = [
        `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(waMessage)}`,
        `whatsapp://send?phone=${SUPPORT_WHATSAPP}&text=${encodeURIComponent(waMessage)}`,
      ];

      let whatsappOpened = false;
      for (const url of waUrls) {
        if (await Linking.canOpenURL(url)) {
          await Linking.openURL(url);
          whatsappOpened = true;
          break;
        }
      }

      // 4. Partilhar a imagem pela folha de partilha do sistema (a pessoa escolhe o WhatsApp)
      if (await Sharing.isAvailableAsync()) {
        await new Promise((resolve) => setTimeout(resolve, whatsappOpened ? 1200 : 0));
        await Sharing.shareAsync(receiptUri, {
          mimeType: 'image/jpeg',
          dialogTitle: 'Enviar comprovativo ao Confere',
        });
      }

      showToast(
        whatsappOpened
          ? 'Pagamento registado. Anexa a foto do comprovativo na conversa do WhatsApp e envia.'
          : 'Pagamento registado. Envia a foto do comprovativo ao nosso apoio pelo WhatsApp.',
        { tone: 'success', duration: 7000 }
      );
      setReceiptUri(null);
      loadPremiumStatus({ silent: true });
    } catch {
      showToast('Não foi possível enviar o pagamento.', { tone: 'danger' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Versão web: com o pagamento à espera, oferece o aviso de aprovação (a app nativa já o tem)
  const enableApprovalNotice = async () => {
    const result = await enableWebPush();
    if (result.ok) showToast('Vamos avisar-te quando o pagamento for validado.', { tone: 'success' });
    else if (result.message) showToast(result.message, { tone: 'danger' });
  };

  const header = <AppHeader title="Premium" back backFallback={ROUTES.more as Href} />;

  if (!premium) {
    return (
      <Screen header={header}>
        <SkeletonList rows={2} />
        <SkeletonList rows={4} />
      </Screen>
    );
  }

  const isPremium = premium.isPremium;
  const status = describeStatus(premium, access);

  const step = (number: number, text: string, children?: ReactNode) => (
    <View style={styles.step}>
      <View style={styles.stepHead}>
        <View style={styles.stepNumber}>
          <Text style={styles.stepNumberText}>{number}</Text>
        </View>
        <Text style={styles.stepText}>{text}</Text>
      </View>
      {children ? <View style={styles.stepBody}>{children}</View> : null}
    </View>
  );

  const copyRow = (label: string, value: string, what: string) => (
    <View style={styles.copyRow}>
      <View style={styles.copyTexts}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={styles.fieldValue} selectable>
          {value}
        </Text>
      </View>
      <IconButton icon="copy-outline" label={`Copiar ${what.toLowerCase()}`} variant="tinted" size={20} onPress={() => copyText(value, what)} />
    </View>
  );

  const references = (withAmount: boolean) =>
    PAYMENT_OPTIONS.map((option) => (
      <View key={option.nome} style={styles.reference}>
        <Text style={styles.referenceTitle}>{option.nome}</Text>
        {'numero' in option ? (
          <>
            <Text style={styles.caption}>{option.hint}</Text>
            {copyRow('Número', option.numero, 'Número')}
          </>
        ) : (
          <>
            {copyRow('Entidade', option.entidade, 'Entidade')}
            {copyRow('Referência', option.referencia, 'Referência')}
          </>
        )}
        {withAmount ? (
          <View style={styles.copyTexts}>
            <Text style={styles.fieldLabel}>Valor</Text>
            <Text style={[styles.fieldValue, styles.amount]}>{formatKz(selectedPackage.price)}</Text>
          </View>
        ) : null}
      </View>
    ));

  const idBox = <View style={styles.reference}>{copyRow('O teu ID', userId, 'ID')}</View>;

  const statusIcon = (
    <View style={[styles.statusIcon, { backgroundColor: theme.colors[`${status.tone}Soft`] }]}>
      <Ionicons name={status.icon} size={28} color={theme.colors[status.tone]} />
    </View>
  );

  return (
    <Screen header={header}>
      <Card padding="lg">
        <View style={styles.statusRow}>
          {/* Toque 7× aqui em 4 segundos para aceder ao painel admin */}
          {isPremium ? (
            statusIcon
          ) : (
            <Pressable onPress={handleSecretTap} accessible={false}>
              {statusIcon}
            </Pressable>
          )}
          <View style={styles.statusTexts}>
            <Badge label={status.badge} tone={status.badgeTone} />
            <Text style={styles.statusTitle}>{status.title}</Text>
          </View>
        </View>
        <Text style={styles.statusBody}>{status.body}</Text>
        {premium.lastSync > 0 ? (
          <Text style={styles.caption}>Estado actualizado {formatLastSync(premium.lastSync)}</Text>
        ) : null}
        {premium.status === 'pending' && pushState === 'off' ? (
          <Button title="Avisar-me quando for aprovado" variant="secondary" icon="notifications-outline" onPress={enableApprovalNotice} />
        ) : null}
        {premium.status === 'pending' && pushState === 'install' ? (
          <Text style={styles.caption}>Instala o Confere no ecrã principal para receberes o aviso quando for aprovado.</Text>
        ) : null}
        <Button title="Actualizar estado" variant="secondary" icon="refresh" loading={isSyncing} onPress={handleSyncStatus} />
      </Card>

      {!isPremium ? (
        <>
          {/* iPhone no browser: a app instalada no ecrã principal não partilha os dados com o Safari,
              por isso um Premium pago aqui não aparece lá. Melhor instalar antes de pagar. */}
          {isIOSWeb() && installState !== 'hidden' ? (
            <Pressable
              onPress={() => setInstallOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="No iPhone, instala o Confere no ecrã principal antes de pagar. Ver como"
              style={({ pressed }) => [styles.iosWarning, pressed && styles.pressed]}
            >
              <Ionicons name="warning-outline" size={22} color={theme.colors.warning} />
              <View style={styles.iosWarningTexts}>
                <Text style={styles.iosWarningTitle}>No iPhone, instala o Confere antes de pagar</Text>
                <Text style={styles.iosWarningBody}>
                  O Premium fica onde pagares. Se pagares aqui no Safari e depois instalares a app no ecrã principal, a app
                  instalada não o terá.
                </Text>
                <Text style={styles.iosWarningLink}>Ver como instalar</Text>
              </View>
            </Pressable>
          ) : null}
          <SectionHeader title="Escolhe o teu plano" />
          <View style={styles.packages} accessibilityRole="radiogroup">
            {PACKAGES.map((pkg) => {
              const selected = selectedPackageId === pkg.id;
              return (
                <Pressable
                  key={pkg.id}
                  onPress={() => setSelectedPackageId(pkg.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${pkg.label}, ${formatKz(pkg.price)}`}
                  style={({ pressed }) => [styles.package, selected && styles.packageSelected, pressed && styles.pressed]}
                >
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={24}
                    color={selected ? theme.colors.primary : theme.colors.textSubtle}
                  />
                  <View style={styles.packageInfo}>
                    <View style={styles.packageTitleRow}>
                      <Text style={styles.packageLabel}>{pkg.label}</Text>
                      {pkg.badge ? <Badge label={pkg.badge} tone={pkg.highlight ? 'primary' : 'success'} /> : null}
                    </View>
                    {pkg.savingNote ? <Text style={styles.saving}>{pkg.savingNote}</Text> : null}
                  </View>
                  <View style={styles.packagePricing}>
                    {pkg.originalPrice !== pkg.price ? (
                      <Text style={styles.originalPrice}>{formatKz(pkg.originalPrice)}</Text>
                    ) : null}
                    <Text style={styles.price}>{formatKz(pkg.price)}</Text>
                    <Text style={styles.caption}>{formatKz(pkg.pricePerMonth)}/mês</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : null}

      <SectionHeader title={isPremium ? 'Os teus benefícios' : 'O que ganhas'} />
      <Card>
        {BENEFITS.map((benefit) => (
          <View key={benefit.text} style={styles.benefit}>
            <Ionicons name={benefit.icon} size={22} color={theme.colors.success} />
            <Text style={styles.benefitText}>{benefit.text}</Text>
          </View>
        ))}
      </Card>

      {isPremium ? (
        <>
          <SectionHeader title="Dados para pagar" />
          <Card>
            <Text style={styles.statusBody}>Para renovar, paga por uma destas formas e indica o teu ID.</Text>
            {references(false)}
            {idBox}
          </Card>
        </>
      ) : (
        <>
          <SectionHeader title="Como pagar" />
          <Card padding="lg">
            {step(1, 'Paga num ATM, no Multicaixa Express ou no Internet Banking.')}
            {step(2, 'Paga por uma destas formas:', references(true))}
            {step(3, 'Indica o teu ID:', idBox)}
            {step(
              4,
              'Tira uma foto ao comprovativo ou escolhe-a da galeria.',
              <>
                {receiptUri ? (
                  <Image source={{ uri: receiptUri }} style={styles.receipt} contentFit="contain" accessibilityLabel="Foto do comprovativo" />
                ) : null}
                <View style={styles.pickRow}>
                  <Button title="Tirar foto" variant="secondary" icon="camera-outline" onPress={takePhoto} style={styles.pickButton} />
                  <Button title="Galeria" variant="secondary" icon="image-outline" onPress={pickFromGallery} style={styles.pickButton} />
                </View>
              </>
            )}
            {step(
              5,
              'Envia o comprovativo.',
              <>
                <Button
                  title="Enviar comprovativo"
                  icon="send"
                  loading={isSubmitting}
                  disabled={!receiptUri}
                  onPress={handleSubmitPayment}
                />
                {!receiptUri ? <Text style={styles.caption}>Primeiro adiciona a foto do comprovativo.</Text> : null}
              </>
            )}
            <View style={styles.note}>
              <Ionicons name="time-outline" size={18} color={theme.colors.textMuted} />
              <Text style={styles.noteText}>
                Validamos os pagamentos em até 24 horas. Recebes uma notificação quando o Premium ficar activo.
              </Text>
            </View>
          </Card>
        </>
      )}

      <Card padding="none">
        <ListItem
          icon="chatbubbles-outline"
          title="Falar connosco"
          subtitle={isPremium ? 'Mudaste de telemóvel? Tens dúvidas sobre o Premium?' : 'Tens dúvidas sobre o Premium? Estamos aqui para ajudar.'}
          onPress={() => router.push(ROUTES.contact as Href)}
        />
      </Card>
      <InstallAppSheet visible={installOpen} onClose={() => setInstallOpen(false)} />
    </Screen>
  );
}

type Tone = 'primary' | 'success' | 'warning' | 'danger';

function describeStatus(
  premium: PremiumStatus,
  access: ReturnType<typeof useAccess>
): { icon: IconName; tone: Tone; badge: string; badgeTone: Tone; title: string; body: string } {
  if (premium.isPremium) {
    return {
      icon: 'trophy-outline',
      tone: 'success',
      badge: 'Activo',
      badgeTone: 'success',
      title: 'Premium activo',
      body: premium.expiresAt
        ? `Válido até ${formatLongDate(premium.expiresAt)}. Obrigado por apoiares o Confere.`
        : 'Obrigado por apoiares o Confere.',
    };
  }
  if (premium.status === 'pending') {
    return {
      icon: 'time-outline',
      tone: 'warning',
      badge: 'Pendente',
      badgeTone: 'warning',
      title: 'Pagamento em validação',
      body: 'Recebemos o teu pagamento. Validamos em até 24 horas e avisamos-te quando o Premium ficar activo.',
    };
  }
  if (premium.status === 'rejected') {
    return {
      icon: 'close-circle-outline',
      tone: 'danger',
      badge: 'Recusado',
      badgeTone: 'danger',
      title: 'Pagamento recusado',
      body:
        (premium.rejectReason ? `Motivo: ${premium.rejectReason}. ` : 'Não conseguimos validar o teu pagamento. ') +
        'Confirma os dados e envia outra vez, ou fala connosco.',
    };
  }
  if (premium.status === 'expired') {
    return {
      icon: 'hourglass-outline',
      tone: 'danger',
      badge: 'Expirado',
      badgeTone: 'danger',
      title: 'O teu Premium terminou',
      body: 'Escolhe um plano e paga para voltares a ter o Premium.',
    };
  }
  if (access?.state === 'trial') {
    const days = access.trialDaysLeft;
    return {
      icon: 'gift-outline',
      tone: days <= 2 ? 'warning' : 'primary',
      badge: days <= 1 ? 'Último dia' : `Faltam ${days} dias`,
      badgeTone: days <= 2 ? 'warning' : 'primary',
      title: 'Teste grátis',
      body: 'Tens acesso a tudo. Depois, activa o Premium para continuares a criar carrinhos.',
    };
  }
  if (access?.state === 'expired') {
    return {
      icon: 'lock-closed-outline',
      tone: 'danger',
      badge: 'Expirado',
      badgeTone: 'danger',
      title: 'O teu teste grátis terminou',
      body: 'Activa o Premium para voltares a criar carrinhos e adicionar produtos.',
    };
  }
  return {
    icon: 'diamond-outline',
    tone: 'primary',
    badge: 'Grátis',
    badgeTone: 'primary',
    title: 'Confere Premium',
    body: 'Desbloqueia todas as funcionalidades.',
  };
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
    statusIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    statusTexts: { flex: 1, gap: t.space.xxs },
    statusTitle: { ...t.type.subtitle, color: t.colors.text },
    statusBody: { ...t.type.body, color: t.colors.textMuted },
    caption: { ...t.type.caption, color: t.colors.textSubtle },

    packages: { gap: t.space.sm },
    package: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.md,
      borderRadius: t.radius.lg,
      borderWidth: 1.5,
      borderColor: t.colors.border,
      backgroundColor: t.colors.surface,
    },
    packageSelected: { borderColor: t.colors.primary, backgroundColor: t.colors.primarySoft },
    pressed: { opacity: 0.85 },
    packageInfo: { flex: 1, gap: t.space.xxs },
    packageTitleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.space.xs },
    packageLabel: { ...t.type.bodyStrong, color: t.colors.text },
    saving: { ...t.type.footnote, color: t.colors.success, fontWeight: '600' },
    packagePricing: { alignItems: 'flex-end' },
    originalPrice: { ...t.type.caption, color: t.colors.textSubtle, textDecorationLine: 'line-through' },
    price: { ...t.type.bodyStrong, color: t.colors.text, fontVariant: ['tabular-nums'] },

    benefit: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
    benefitText: { ...t.type.body, color: t.colors.text, flex: 1 },

    step: { gap: t.space.sm },
    stepHead: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm },
    stepNumber: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.primary,
    },
    stepNumberText: { ...t.type.footnote, fontWeight: '700', color: t.colors.onPrimary },
    stepText: { ...t.type.body, color: t.colors.text, flex: 1, paddingTop: 2 },
    stepBody: { gap: t.space.sm },

    reference: {
      gap: t.space.xs,
      padding: t.space.sm,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surfaceMuted,
    },
    referenceTitle: { ...t.type.bodyStrong, color: t.colors.text },
    copyRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs },
    copyTexts: { flex: 1 },
    fieldLabel: { ...t.type.caption, color: t.colors.textMuted },
    fieldValue: { ...t.type.bodyStrong, color: t.colors.text, fontVariant: ['tabular-nums'] },
    amount: { color: t.colors.primary },

    receipt: {
      width: '100%',
      height: 220,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surfaceMuted,
    },
    pickRow: { flexDirection: 'row', gap: t.space.xs },
    pickButton: { flex: 1 },

    note: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.xs },
    iosWarning: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.space.sm,
      padding: t.space.md,
      borderRadius: t.radius.lg,
      borderWidth: 1,
      borderColor: t.colors.warning,
      backgroundColor: t.colors.warningSoft,
    },
    iosWarningTexts: { flex: 1, gap: 4 },
    iosWarningTitle: { ...t.type.bodyStrong, color: t.colors.text },
    iosWarningBody: { ...t.type.footnote, color: t.colors.textMuted },
    iosWarningLink: { ...t.type.footnote, fontWeight: '700', color: t.colors.primary },
    noteText: { ...t.type.footnote, color: t.colors.textMuted, flex: 1 },
  });
