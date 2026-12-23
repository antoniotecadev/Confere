/**
 * "As minhas compras": o saldo (quantas idas ao supermercado ainda tem), quanto já carregou,
 * usou e pagou, o histórico, e o "Carregar compras" (escolher a quantidade, pagar e enviar a foto
 * do comprovativo, que vai directa para o painel do admin).
 */
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, type Href } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { InstallAppSheet, useInstallState } from '@/components/InstallApp';
import { AppHeader, Badge, Button, Card, Chip, IconButton, ListItem, Screen, SectionHeader } from '@/components/ui';
import {
  clampPurchases,
  FREE_PURCHASES,
  MAX_PURCHASES,
  MIN_PURCHASES,
  PRICE_PER_PURCHASE,
  priceOf,
  purchasesLabel,
  QUICK_AMOUNTS,
} from '@/constants/credits';
import type { Theme } from '@/constants/theme';
import { useAccess } from '@/hooks/use-access';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { useWebPushState } from '@/hooks/use-web-push';
import { isOnline } from '@/services/network';
import { PremiumService, type PaymentInfo, type UsageEntry } from '@/services/PremiumService';
import { prepareReceipt, uploadReceipt, type PreparedReceipt } from '@/services/ReceiptService';
import { UserService } from '@/services/UserService';
import { enableWebPush } from '@/services/WebPush';
import { isIOSWeb } from '@/utils/browser';
import { formatShortDate, monthName } from '@/utils/date';
import { NO_INTERNET } from '@/utils/offline-message';
import { formatKz } from '@/utils/price';
import { ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';

type IconName = ComponentProps<typeof Ionicons>['name'];
type Tone = 'primary' | 'success' | 'warning' | 'danger';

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
/** No histórico, as últimas N compras usadas (com "Ver todas"). */
const USAGE_PREVIEW = 5;

// Acesso escondido ao painel de administração: 7 toques em 4 segundos no ícone do saldo
const SECRET_TAPS = 7;
const SECRET_WINDOW = 4000; // ms

const formatLongDate = (timestamp: number) => {
  const date = new Date(timestamp);
  return `${date.getDate()} de ${monthName(date)} de ${date.getFullYear()}`;
};

const formatLastSync = (timestamp: number) => {
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'agora mesmo';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
};

const receiptMessage = (compras: number, userId: string) =>
  `*Comprovativo de pagamento — Confere*\n\n` +
  `ID: ${userId}\n` +
  `Compras: ${compras}\n` +
  `Valor: ${formatKz(priceOf(compras))}\n` +
  `Data: ${formatLongDate(Date.now())}`;

/** Compras que o admin carregou num pagamento aprovado (os antigos por período não contam). */
const creditedOf = (p: PaymentInfo) => (p.status === 'approved' ? (p.credited ?? p.compras ?? 0) : 0);
const paidOf = (p: PaymentInfo) => (p.status === 'approved' ? (p.amountReceived ?? p.amount) : 0);

/** "Carregámos 15 compras. Pediste 20, mas o pagamento recebido foi de 1 500 Kz." */
export function adjustmentText(p: PaymentInfo): string | null {
  if (p.status !== 'approved' || p.credited === null || p.compras === null || p.credited === p.compras) return null;
  const received = p.amountReceived !== null ? `, mas o pagamento recebido foi de ${formatKz(p.amountReceived)}` : '';
  return `Carregámos ${purchasesLabel(p.credited)}. Pediste ${p.compras}${received}.${p.adjustNote ? ` ${p.adjustNote}` : ''}`;
}

async function copyText(text: string, what: string) {
  try {
    await Clipboard.setStringAsync(text);
    showToast(`${what} copiado`, { tone: 'success' });
  } catch {
    showToast(`Não foi possível copiar ${what.toLowerCase()}.`, { tone: 'danger' });
  }
}

/**
 * WhatsApp (opcional): a foto já chega ao painel, mas há quem prefira falar connosco. Na web,
 * a folha de partilha do browser leva a foto e o texto juntos (tem de vir de um toque).
 */
async function sendByWhatsApp(text: string, receipt: PreparedReceipt | null) {
  if (Platform.OS === 'web' && receipt && typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const bytes = Uint8Array.from(atob(receipt.base64), (c) => c.charCodeAt(0));
      const file = new File([bytes], 'comprovativo.jpg', { type: 'image/jpeg' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], text });
        return;
      }
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return;
    }
  }
  if (Platform.OS !== 'web' && receipt && (await Sharing.isAvailableAsync())) {
    await Clipboard.setStringAsync(text).catch(() => {});
    showToast('Mensagem copiada: cola-a junto com a foto.', { tone: 'success' });
    await Sharing.shareAsync(receipt.uri, { mimeType: 'image/jpeg', dialogTitle: 'Enviar comprovativo ao Confere' });
    return;
  }
  await Linking.openURL(`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(text)}`);
}

export default function PremiumScreen() {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const access = useAccess();
  const [pushState] = useWebPushState();
  const installState = useInstallState();
  const [installOpen, setInstallOpen] = useState(false);

  const [userId, setUserId] = useState('');
  const [payments, setPayments] = useState<PaymentInfo[] | null>(null);
  const [usage, setUsage] = useState<UsageEntry[] | null>(null);
  const [showAllUsage, setShowAllUsage] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const [count, setCount] = useState<number>(QUICK_AMOUNTS[1]);
  const [countText, setCountText] = useState(String(QUICK_AMOUNTS[1]));
  const [receipt, setReceipt] = useState<PreparedReceipt | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** Depois de enviar: a foto não chegou ao servidor (para oferecer o WhatsApp). */
  const [sent, setSent] = useState<{ compras: number; receipt: PreparedReceipt | null; uploaded: boolean } | null>(null);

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

  const loadHistory = useCallback(async ({ silent = false } = {}) => {
    try {
      const [id, online] = await Promise.all([UserService.getUserId(), isOnline()]);
      setUserId(id);
      if (!online && !silent) showToast(`${NO_INTERNET} Por agora estás a ver o último saldo guardado.`);
      if (online) await PremiumService.getAccess();
      const history = await PremiumService.getHistory();
      // Sem servidor, mantém o que já se viu (os carregamentos só existem lá)
      setPayments(history.offline ? (current) => current ?? [] : history.payments);
      setUsage((current) => (history.offline && current && current.length > history.usage.length ? current : history.usage));
    } catch (error) {
      console.error('Erro ao carregar as compras:', error);
      setPayments((current) => current ?? []);
      setUsage((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      await PremiumService.syncStatus();
      await loadHistory({ silent: true });
      showToast('Saldo actualizado', { tone: 'success' });
    } catch {
      showToast('Não foi possível actualizar. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta outra vez.', {
        tone: 'danger',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // ── Quantidade ────────────────────────────────────────────────────────────
  const setAmount = (value: number) => {
    const next = clampPurchases(value);
    setCount(next);
    setCountText(String(next));
  };
  const typedCount = Number(countText.replace(/\D/g, ''));
  const countError =
    countText.trim() === '' || typedCount < MIN_PURCHASES
      ? `O mínimo são ${MIN_PURCHASES} compras.`
      : typedCount > MAX_PURCHASES
        ? `O máximo são ${MAX_PURCHASES} compras de cada vez.`
        : null;

  // ── Foto ──────────────────────────────────────────────────────────────────
  const applyAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    setPreparing(true);
    try {
      setReceipt(await prepareReceipt(asset.uri, asset.width, asset.height));
    } catch (error) {
      console.error('Erro ao preparar a foto:', error);
      showToast('Não foi possível usar esta foto. Experimenta outra.', { tone: 'danger' });
    } finally {
      setPreparing(false);
    }
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showToast('Precisamos de acesso à câmara para tirar a foto.', { tone: 'danger' });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
    if (!result.canceled) await applyAsset(result.assets[0]);
  };

  const pickFromGallery = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showToast('Precisamos de acesso à galeria para escolher o comprovativo.', { tone: 'danger' });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.8 });
    if (!result.canceled) await applyAsset(result.assets[0]);
  };

  // ── Enviar ────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (countError || !receipt) return;
    const compras = clampPurchases(typedCount);
    setIsSubmitting(true);
    try {
      const result = await PremiumService.submitPayment(compras);
      if (!result.success || !result.paymentId) {
        showToast(result.message || 'Não foi possível enviar o pedido.', { tone: 'danger' });
        return;
      }
      const id = userId || (await UserService.getUserId());
      const uploaded = await uploadReceipt(id, result.paymentId, receipt);
      setSent({ compras, receipt, uploaded });
      setReceipt(null);
      showToast(
        uploaded
          ? 'Pedido enviado. Vamos confirmar o pagamento e carregar as compras.'
          : 'Pedido registado, mas a foto não chegou. Envia-a pelo WhatsApp (botão em baixo).',
        { tone: uploaded ? 'success' : 'danger', duration: 6000 }
      );
      void loadHistory({ silent: true });
    } finally {
      setIsSubmitting(false);
    }
  };

  const enableApprovalNotice = async () => {
    const result = await enableWebPush();
    if (result.ok) showToast('Vamos avisar-te quando as compras forem carregadas.', { tone: 'success' });
    else if (result.message) showToast(result.message, { tone: 'danger' });
  };

  // ── Contas ────────────────────────────────────────────────────────────────
  const remaining = access?.remaining ?? 0;
  const unlimited = access?.mode === 'unlimited';
  const pending = access?.pendingPayment ?? payments?.find((p) => p.status === 'pending') ?? null;
  const loaded = FREE_PURCHASES + (payments ?? []).reduce((sum, p) => sum + creditedOf(p), 0);
  const used = (usage ?? []).filter((u) => !u.unlimited).length;
  const paid = (payments ?? []).reduce((sum, p) => sum + paidOf(p), 0);
  const last = payments?.[0] ?? access?.lastPayment ?? null;
  const lastAdjustment = last ? adjustmentText(last) : null;
  const lastRejected = last?.status === 'rejected' ? last : null;

  const tone: Tone = unlimited ? 'success' : remaining === 0 ? 'danger' : remaining <= 2 ? 'warning' : 'primary';

  // ── Partes ────────────────────────────────────────────────────────────────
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

  const references = PAYMENT_OPTIONS.map((option) => (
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
      <View style={styles.copyTexts}>
        <Text style={styles.fieldLabel}>Valor</Text>
        <Text style={[styles.fieldValue, styles.amount]}>{countError ? '—' : formatKz(priceOf(typedCount))}</Text>
      </View>
    </View>
  ));

  const idBox = <View style={styles.reference}>{copyRow('O teu ID', userId, 'ID')}</View>;

  const balanceIcon = (
    <View style={[styles.statusIcon, { backgroundColor: theme.colors[`${tone}Soft`] }]}>
      <Ionicons name={unlimited ? 'infinite-outline' : 'wallet-outline'} size={28} color={theme.colors[tone]} />
    </View>
  );

  const header = <AppHeader title="As minhas compras" back backFallback={ROUTES.more as Href} />;

  return (
    <Screen header={header}>
      {/* Saldo */}
      <Card padding="lg">
        <View style={styles.statusRow}>
          {/* Toque 7× aqui em 4 segundos para aceder ao painel admin */}
          <Pressable onPress={handleSecretTap} accessible={false}>
            {balanceIcon}
          </Pressable>
          <View style={styles.statusTexts}>
            {unlimited ? (
              <>
                <Badge label="Ilimitado" tone="success" />
                <Text style={styles.statusTitle}>Plano ilimitado activo</Text>
              </>
            ) : (
              <>
                <Text style={styles.balance} accessibilityLabel={`${purchasesLabel(remaining)} disponíveis`}>
                  {remaining}
                </Text>
                <Text style={styles.balanceLabel}>{remaining === 1 ? 'compra disponível' : 'compras disponíveis'}</Text>
              </>
            )}
          </View>
        </View>
        <Text style={styles.statusBody}>
          {unlimited && access?.unlimitedUntil
            ? `O teu plano antigo dá compras ilimitadas até ${formatLongDate(access.unlimitedUntil)}. Depois, passas a usar o saldo de compras.`
            : remaining === 0
              ? 'Não tens compras disponíveis. Carrega para a próxima ida ao supermercado.'
              : 'Cada ida ao supermercado usa 1 compra, ao pôr o 1.º produto no carrinho. O saldo não expira.'}
        </Text>

        {!unlimited ? (
          <View style={styles.stats}>
            <Stat label="Carregadas" value={String(loaded)} hint={`inclui ${FREE_PURCHASES} grátis`} styles={styles} />
            <Stat label="Usadas" value={usage ? String(used) : '—'} styles={styles} />
            <Stat label="Pago" value={formatKz(paid)} styles={styles} />
          </View>
        ) : null}

        {access?.suspended ? (
          <View style={[styles.notice, { backgroundColor: theme.colors.dangerSoft }]}>
            <Ionicons name="ban-outline" size={20} color={theme.colors.danger} />
            <Text style={styles.noticeText}>
              A tua conta está suspensa{access.suspended.reason ? `. Motivo: ${access.suspended.reason}` : ''}. Continuas a ver
              os teus carrinhos, mas não podes criar nem editar. Fala connosco se achas que é engano.
            </Text>
          </View>
        ) : null}
        {lastAdjustment ? (
          <View style={[styles.notice, { backgroundColor: theme.colors.primarySoft }]}>
            <Ionicons name="information-circle-outline" size={20} color={theme.colors.primary} />
            <Text style={styles.noticeText}>{lastAdjustment}</Text>
          </View>
        ) : null}
        {lastRejected ? (
          <View style={[styles.notice, { backgroundColor: theme.colors.dangerSoft }]}>
            <Ionicons name="close-circle-outline" size={20} color={theme.colors.danger} />
            <Text style={styles.noticeText}>
              O último pedido ({lastRejected.compras ? purchasesLabel(lastRejected.compras) : formatKz(lastRejected.amount)}) foi
              recusado{lastRejected.rejectReason ? `: ${lastRejected.rejectReason}` : '.'} Se achas que é engano, fala connosco.
            </Text>
          </View>
        ) : null}

        {access?.lastSync ? <Text style={styles.caption}>Saldo actualizado {formatLastSync(access.lastSync)}</Text> : null}
        <Button title="Actualizar saldo" variant="secondary" icon="refresh" loading={isSyncing} onPress={handleSync} />
      </Card>

      {/* Pedido à espera */}
      {pending ? (
        <Card padding="lg">
          <View style={styles.statusRow}>
            <View style={[styles.statusIcon, { backgroundColor: theme.colors.warningSoft }]}>
              <Ionicons name="time-outline" size={28} color={theme.colors.warning} />
            </View>
            <View style={styles.statusTexts}>
              <Badge label="Em validação" tone="warning" />
              <Text style={styles.statusTitle}>
                {pending.compras ? `${purchasesLabel(pending.compras)} (${formatKz(pending.amount)})` : formatKz(pending.amount)}
              </Text>
            </View>
          </View>
          <Text style={styles.statusBody}>
            Recebemos o teu pedido. Assim que confirmarmos o pagamento, as compras entram no teu saldo. Normalmente demora
            poucas horas.
          </Text>
          {pushState === 'off' ? (
            <Button title="Avisar-me quando estiver carregado" variant="secondary" icon="notifications-outline" onPress={enableApprovalNotice} />
          ) : null}
          {pushState === 'install' ? (
            <Text style={styles.caption}>Instala o Confere no ecrã principal para receberes o aviso.</Text>
          ) : null}
          {sent && !sent.uploaded ? (
            <Button
              title="Enviar a foto pelo WhatsApp"
              icon="logo-whatsapp"
              onPress={() => void sendByWhatsApp(receiptMessage(sent.compras, userId), sent.receipt)}
            />
          ) : null}
        </Card>
      ) : null}

      {/* Carregar */}
      {!pending && !unlimited ? (
        <>
          {/* iPhone no browser: a app instalada no ecrã principal não partilha os dados com o Safari,
              por isso compras carregadas aqui não aparecem lá. Melhor instalar antes de pagar. */}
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
                  As compras ficam onde as carregares. Se carregares aqui no Safari e depois instalares a app no ecrã
                  principal, a app instalada não as terá.
                </Text>
                <Text style={styles.iosWarningLink}>Ver como instalar</Text>
              </View>
            </Pressable>
          ) : null}

          <SectionHeader title="Carregar compras" />
          <Card padding="lg">
            <Text style={styles.statusBody}>
              {formatKz(PRICE_PER_PURCHASE)} por compra (1 ida ao supermercado). Mínimo {MIN_PURCHASES}.
            </Text>
            <View style={styles.stepper}>
              <IconButton
                icon="remove"
                label="Menos 1 compra"
                variant="tinted"
                size={26}
                disabled={typedCount <= MIN_PURCHASES}
                onPress={() => setAmount((countError ? count : typedCount) - 1)}
              />
              <TextInput
                value={countText}
                onChangeText={(text) => setCountText(text.replace(/\D/g, '').slice(0, 3))}
                onBlur={() => setAmount(typedCount || count)}
                keyboardType="number-pad"
                inputMode="numeric"
                accessibilityLabel="Número de compras"
                style={styles.countInput}
                selectTextOnFocus
              />
              <IconButton
                icon="add"
                label="Mais 1 compra"
                variant="tinted"
                size={26}
                disabled={typedCount >= MAX_PURCHASES}
                onPress={() => setAmount((countError ? count : typedCount) + 1)}
              />
            </View>
            <Text style={styles.countLabel}>compras</Text>
            <View style={styles.quick}>
              {QUICK_AMOUNTS.map((value) => (
                <Chip key={value} label={String(value)} selected={!countError && typedCount === value} onPress={() => setAmount(value)} />
              ))}
            </View>
            {countError ? <Text style={styles.error}>{countError}</Text> : null}
            <View style={styles.totalBox} accessibilityLiveRegion="polite">
              <Text style={styles.totalLabel}>Total a pagar</Text>
              <Text style={styles.total}>{countError ? '—' : formatKz(priceOf(typedCount))}</Text>
            </View>
          </Card>

          <SectionHeader title="Como pagar" />
          <Card padding="lg">
            {step(1, 'Paga por uma destas formas (ATM, Multicaixa Express ou Internet Banking):', references)}
            {step(2, 'O teu ID (já vai com o pedido; útil se nos contactares):', idBox)}
            {step(
              3,
              'Tira uma foto ao comprovativo ou escolhe-a da galeria.',
              <>
                {receipt ? (
                  <Image source={{ uri: receipt.uri }} style={styles.receipt} contentFit="contain" accessibilityLabel="Foto do comprovativo" />
                ) : null}
                <View style={styles.pickRow}>
                  <Button title="Tirar foto" variant="secondary" icon="camera-outline" onPress={takePhoto} loading={preparing} style={styles.pickButton} />
                  <Button title="Galeria" variant="secondary" icon="image-outline" onPress={pickFromGallery} disabled={preparing} style={styles.pickButton} />
                </View>
              </>
            )}
            {step(
              4,
              'Envia o pedido. A foto chega-nos directamente.',
              <>
                <Button
                  title={countError ? 'Enviar pedido' : `Enviar pedido de ${purchasesLabel(typedCount)}`}
                  icon="send"
                  loading={isSubmitting}
                  disabled={!receipt || !!countError || preparing}
                  onPress={handleSubmit}
                />
                {!receipt ? <Text style={styles.caption}>Primeiro adiciona a foto do comprovativo.</Text> : null}
              </>
            )}
            <View style={styles.note}>
              <Ionicons name="time-outline" size={18} color={theme.colors.textMuted} />
              <Text style={styles.noteText}>
                Confirmamos os pagamentos em até 24 horas. Se o valor recebido for diferente, carregamos as compras que
                correspondem ao que recebemos e avisamos-te.
              </Text>
            </View>
          </Card>
        </>
      ) : null}

      {/* Como funciona */}
      <SectionHeader title="Como funciona" />
      <Card>
        <Info icon="cart-outline" text="1 compra = 1 ida ao supermercado (1 carrinho)." styles={styles} color={theme.colors.primary} />
        <Info
          icon="time-outline"
          text="Gasta-se ao pôr o 1.º produto. O carrinho fica aberto 24 horas; depois fica no histórico."
          styles={styles}
          color={theme.colors.primary}
        />
        <Info
          icon="gift-outline"
          text="Histórico, listas, estatísticas, comparações e calculadora são sempre grátis."
          styles={styles}
          color={theme.colors.primary}
        />
        <Info icon="infinite-outline" text="O saldo não expira." styles={styles} color={theme.colors.primary} />
      </Card>

      {/* Histórico */}
      {payments && payments.length ? (
        <>
          <SectionHeader title="Carregamentos" />
          <Card padding="none">
            {payments.map((p, index) => (
              <PaymentRow key={p.id} payment={p} divider={index < payments.length - 1} styles={styles} />
            ))}
          </Card>
        </>
      ) : null}

      {usage && usage.length ? (
        <>
          <SectionHeader title="Compras usadas" />
          <Card padding="none">
            {(showAllUsage ? usage : usage.slice(0, USAGE_PREVIEW)).map((u, index, list) => (
              <ListItem
                key={u.cartId}
                icon="cart-outline"
                title={u.store || 'Supermercado'}
                subtitle={`${formatShortDate(u.at)}${u.unlimited ? ' · plano ilimitado' : ''}${u.local ? ' · por enviar' : ''}`}
                divider={index < list.length - 1}
              />
            ))}
          </Card>
          {usage.length > USAGE_PREVIEW ? (
            <Button
              title={showAllUsage ? 'Ver menos' : `Ver todas (${usage.length})`}
              variant="ghost"
              size="small"
              onPress={() => setShowAllUsage((value) => !value)}
            />
          ) : null}
        </>
      ) : null}

      <Card padding="none">
        <ListItem
          icon="swap-horizontal-outline"
          title="Tens compras noutro sítio?"
          subtitle="Mudaste de telemóvel, limpaste os dados ou carregaste no Safari antes de instalar? Fala connosco com o ID antigo e passamos o saldo para este."
          onPress={() => router.push(`${ROUTES.contact}?assunto=transferir` as Href)}
          divider
        />
        <ListItem
          icon="chatbubbles-outline"
          title="Falar connosco"
          subtitle="Dúvidas sobre as compras ou um pagamento?"
          onPress={() => router.push(ROUTES.contact as Href)}
          divider
        />
        <ListItem
          icon="logo-whatsapp"
          title="WhatsApp"
          subtitle="Preferes enviar o comprovativo pelo WhatsApp? Também dá."
          onPress={() => void sendByWhatsApp(receiptMessage(clampPurchases(typedCount || count), userId), sent?.receipt ?? receipt)}
        />
      </Card>
      <InstallAppSheet visible={installOpen} onClose={() => setInstallOpen(false)} />
    </Screen>
  );
}

type Styles = ReturnType<typeof makeStyles>;

function Stat({ label, value, hint, styles }: { label: string; value: string; hint?: string; styles: Styles }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
    </View>
  );
}

function Info({ icon, text, styles, color }: { icon: IconName; text: string; styles: Styles; color: string }) {
  return (
    <View style={styles.benefit}>
      <Ionicons name={icon} size={22} color={color} />
      <Text style={styles.benefitText}>{text}</Text>
    </View>
  );
}

function PaymentRow({ payment: p, divider, styles }: { payment: PaymentInfo; divider: boolean; styles: Styles }) {
  const title = p.compras
    ? p.status === 'approved' && p.credited !== null && p.credited !== p.compras
      ? `${purchasesLabel(p.credited)} (pediste ${p.compras})`
      : purchasesLabel(p.compras)
    : p.durationDays
      ? `Plano de ${p.durationDays} dias`
      : 'Pagamento';
  const status =
    p.status === 'approved'
      ? { label: 'Carregado', tone: 'success' as const }
      : p.status === 'rejected'
        ? { label: 'Recusado', tone: 'danger' as const }
        : { label: 'Em validação', tone: 'warning' as const };
  return (
    <View style={[styles.paymentRow, divider && styles.paymentDivider]}>
      <View style={styles.flex}>
        <Text style={styles.paymentTitle}>{title}</Text>
        <Text style={styles.caption}>
          {formatShortDate(p.createdAt)} · {formatKz(p.status === 'approved' ? (p.amountReceived ?? p.amount) : p.amount)}
        </Text>
        {p.status === 'rejected' && p.rejectReason ? <Text style={styles.caption}>{p.rejectReason}</Text> : null}
      </View>
      <Badge label={status.label} tone={status.tone} />
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    flex: { flex: 1 },
    statusRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm },
    statusIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
    statusTexts: { flex: 1, gap: t.space.xxs },
    statusTitle: { ...t.type.subtitle, color: t.colors.text },
    statusBody: { ...t.type.body, color: t.colors.textMuted },
    balance: { fontSize: 40, lineHeight: 46, fontWeight: '800', color: t.colors.text, fontVariant: ['tabular-nums'] },
    balanceLabel: { ...t.type.footnote, color: t.colors.textMuted, marginTop: -4 },
    caption: { ...t.type.caption, color: t.colors.textSubtle },
    error: { ...t.type.footnote, color: t.colors.danger, textAlign: 'center' },
    pressed: { opacity: 0.85 },

    stats: { flexDirection: 'row', gap: t.space.xs },
    stat: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: t.space.sm,
      paddingHorizontal: t.space.xs,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surfaceMuted,
    },
    statValue: { ...t.type.bodyStrong, color: t.colors.text, fontVariant: ['tabular-nums'] },
    statLabel: { ...t.type.caption, color: t.colors.textMuted },
    statHint: { fontSize: 11, lineHeight: 14, color: t.colors.textSubtle },

    notice: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.xs, padding: t.space.sm, borderRadius: t.radius.md },
    noticeText: { ...t.type.footnote, color: t.colors.text, flex: 1 },

    stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: t.space.md },
    countInput: {
      minWidth: 110,
      textAlign: 'center',
      fontSize: 40,
      fontWeight: '800',
      color: t.colors.text,
      paddingVertical: t.space.xs,
      borderBottomWidth: 2,
      borderBottomColor: t.colors.primary,
      fontVariant: ['tabular-nums'],
    },
    countLabel: { ...t.type.footnote, color: t.colors.textMuted, textAlign: 'center', marginTop: -t.space.xs },
    quick: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: t.space.xs },
    totalBox: {
      alignItems: 'center',
      padding: t.space.md,
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.primarySoft,
    },
    totalLabel: { ...t.type.footnote, color: t.colors.textMuted },
    total: { fontSize: 32, lineHeight: 38, fontWeight: '800', color: t.colors.primary, fontVariant: ['tabular-nums'] },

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

    reference: { gap: t.space.xs, padding: t.space.sm, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceMuted },
    referenceTitle: { ...t.type.bodyStrong, color: t.colors.text },
    copyRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.xs },
    copyTexts: { flex: 1 },
    fieldLabel: { ...t.type.caption, color: t.colors.textMuted },
    fieldValue: { ...t.type.bodyStrong, color: t.colors.text, fontVariant: ['tabular-nums'] },
    amount: { color: t.colors.primary },

    receipt: { width: '100%', height: 220, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceMuted },
    pickRow: { flexDirection: 'row', gap: t.space.xs },
    pickButton: { flex: 1 },

    note: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.xs },
    noteText: { ...t.type.footnote, color: t.colors.textMuted, flex: 1 },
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

    paymentRow: { flexDirection: 'row', alignItems: 'center', gap: t.space.sm, padding: t.space.md },
    paymentDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border },
    paymentTitle: { ...t.type.bodyStrong, color: t.colors.text },
  });
