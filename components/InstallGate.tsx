import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InstallSteps, useInstallState } from '@/components/InstallApp';
import { Button } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { inAppBrowser, isDesktopWeb, isIOSWeb, type InAppBrowser } from '@/utils/browser';
import { closeInstallGate, getInstallGateVisible, subscribeInstallGate } from '@/utils/install-gate';
import { promptInstall } from '@/utils/install-prompt';
import { showToast } from '@/utils/toast';

type IconName = keyof typeof Ionicons.glyphMap;
type Step = 'invite' | 'confirm' | 'done';

const REASONS: { icon: IconName; text: string }[] = [
  { icon: 'flash-outline', text: 'Abre com um toque, como as outras apps.' },
  { icon: 'shield-checkmark-outline', text: 'As tuas compras e o teu saldo ficam guardados nesta app.' },
  { icon: 'notifications-outline', text: 'Recebes os lembretes e o aviso quando o teu saldo for carregado.' },
];

const IN_APP_NAME: Record<InAppBrowser, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  'outra app': 'outra app',
};

/**
 * Primeiro ecrã da versão web, por cima de tudo: convida a pôr o Confere no ecrã principal antes de
 * começar. Pode recusar-se, mas só depois de ler o que acontece aos dados no browser — no iPhone o
 * Safari e a app instalada não partilham nada, e quem abrir noutro browser vê tudo vazio.
 */
export function InstallGate() {
  const visible = useSyncExternalStore(subscribeInstallGate, getInstallGateVisible, () => false);
  const pathname = usePathname();
  // O painel admin abre-se no computador: não faz sentido pedir para instalar
  if (!visible || pathname.startsWith('/admin')) return null;
  return <InstallGateContent />;
}

function InstallGateContent() {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const installState = useInstallState();
  const [step, setStep] = useState<Step>('invite');
  const [installing, setInstalling] = useState(false);

  const iPhone = isIOSWeb();
  const desktop = isDesktopWeb();
  const inApp = inAppBrowser();

  const install = async () => {
    setInstalling(true);
    try {
      if (await promptInstall()) setStep('done');
    } finally {
      setInstalling(false);
    }
  };

  const copyLink = async () => {
    try {
      await Clipboard.setStringAsync(window.location.origin + '/');
      showToast('Link copiado. Cola-o no Chrome ou no Safari.', { tone: 'success' });
    } catch {
      showToast(`Não foi possível copiar. O endereço é ${window.location.host}`);
    }
  };

  let body: ReactNode;
  if (step === 'confirm') {
    body = (
      <>
        <View style={[styles.badge, { backgroundColor: theme.colors.warningSoft }]}>
          <Ionicons name="alert-circle-outline" size={36} color={theme.colors.warning} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Tens a certeza?
        </Text>
        <Text style={styles.lead}>Se usares o Confere no browser:</Text>
        <View style={styles.list}>
          <Consequence text="As tuas compras e o saldo ficam só neste browser. Se abrires noutro browser, ou noutro telemóvel, aparece tudo vazio. Não perdeste nada: continua guardado aqui." />
          <Consequence text="Se apagares os dados do browser, perdes as compras e o saldo deste telemóvel." />
          {iPhone ? (
            <Consequence text="No iPhone, se instalares mais tarde, a app instalada começa vazia: o iPhone separa o Safari da app do ecrã principal." />
          ) : null}
        </View>
        <View style={styles.actions}>
          <Button title="Instalar agora" icon="download-outline" onPress={() => setStep('invite')} />
          <Button title="Entendi, continuar no browser" variant="ghost" onPress={() => closeInstallGate('browser')} />
        </View>
      </>
    );
  } else if (step === 'done') {
    body = (
      <>
        <View style={[styles.badge, { backgroundColor: theme.colors.successSoft }]}>
          <Ionicons name="checkmark-circle" size={40} color={theme.colors.success} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Pronto!
        </Text>
        <Text style={styles.lead}>Agora abre o Confere pelo ícone no ecrã principal do telemóvel.</Text>
        {iPhone ? (
          <Text style={styles.note}>
            Usa sempre o ícone: o que fizeres aqui no Safari não aparece na app instalada.
          </Text>
        ) : null}
        <View style={styles.actions}>
          <Button
            title="Continuar aqui no browser"
            variant="secondary"
            onPress={() => closeInstallGate(iPhone ? 'browser' : 'installed')}
          />
        </View>
      </>
    );
  } else {
    body = (
      <>
        <Image source={require('@/assets/images/icon.png')} style={styles.icon} accessible={false} />
        <Text style={styles.title} accessibilityRole="header">
          {desktop ? 'Instala o Confere' : 'Instala o Confere no teu telemóvel'}
        </Text>
        <View style={styles.list}>
          {REASONS.map((reason) => (
            <View key={reason.text} style={styles.reason}>
              <Ionicons name={reason.icon} size={22} color={theme.colors.primary} />
              <Text style={styles.reasonText}>{reason.text}</Text>
            </View>
          ))}
        </View>

        {inApp ? (
          <View style={styles.warning}>
            <Ionicons name="warning-outline" size={22} color={theme.colors.warning} />
            <View style={styles.warningTexts}>
              <Text style={styles.warningTitle}>Estás a abrir o Confere dentro do {IN_APP_NAME[inApp]}</Text>
              <Text style={styles.warningBody}>
                Aqui não dá para instalar e os teus dados podem perder-se. Toca nos três pontos (⋯ ou ⋮) e escolhe
                «Abrir no browser»{iPhone ? ' ou «Abrir no Safari»' : ' ou «Abrir no Chrome»'}. Também podes copiar o
                link e colá-lo no {iPhone ? 'Safari' : 'Chrome'}.
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.actions}>
          {inApp ? (
            <Button title="Copiar o link" icon="copy-outline" onPress={() => void copyLink()} />
          ) : installState === 'prompt' ? (
            <Button title="Instalar" icon="download-outline" loading={installing} onPress={() => void install()} />
          ) : (
            <>
              <InstallSteps lead="Segue estes passos:" showNote={false} />
              {desktop ? null : (
                <Button title="Já instalei" icon="checkmark" variant="secondary" onPress={() => setStep('done')} />
              )}
            </>
          )}
          <Button
            title={desktop ? 'Agora não' : inApp ? 'Continuar aqui mesmo' : 'Continuar no browser'}
            variant="ghost"
            onPress={() => (desktop ? closeInstallGate('browser') : setStep('confirm'))}
          />
        </View>
      </>
    );
  }

  return (
    <View style={styles.overlay} accessibilityViewIsModal>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + theme.space.xl, paddingBottom: insets.bottom + theme.space.xl },
        ]}
      >
        {body}
      </ScrollView>
    </View>
  );
}

function Consequence({ text }: { text: string }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  return (
    <View style={styles.reason}>
      <Ionicons name="ellipse" size={8} color={theme.colors.textMuted} style={styles.bullet} />
      <Text style={styles.reasonText}>{text}</Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    overlay: { ...StyleSheet.absoluteFill, zIndex: 1000, backgroundColor: t.colors.background },
    content: {
      flexGrow: 1,
      justifyContent: 'center',
      alignItems: 'stretch',
      gap: t.space.md,
      paddingHorizontal: t.space.lg,
      width: '100%',
      maxWidth: 480,
      alignSelf: 'center',
    },
    icon: { width: 88, height: 88, borderRadius: 20, alignSelf: 'center' },
    badge: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
    title: { ...t.type.title, color: t.colors.text, textAlign: 'center' },
    lead: { ...t.type.body, color: t.colors.text, textAlign: 'center' },
    note: { ...t.type.footnote, color: t.colors.textMuted, textAlign: 'center' },
    list: { gap: t.space.sm },
    reason: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm },
    bullet: { marginTop: 8 },
    reasonText: { ...t.type.body, color: t.colors.text, flex: 1 },
    warning: {
      flexDirection: 'row',
      gap: t.space.sm,
      padding: t.space.md,
      borderRadius: t.radius.lg,
      borderWidth: 1,
      borderColor: t.colors.warning,
      backgroundColor: t.colors.warningSoft,
    },
    warningTexts: { flex: 1, gap: 4 },
    warningTitle: { ...t.type.bodyStrong, color: t.colors.text },
    warningBody: { ...t.type.footnote, color: t.colors.textMuted },
    actions: { gap: t.space.sm, marginTop: t.space.xs },
  });
