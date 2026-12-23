import Ionicons from '@expo/vector-icons/Ionicons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Sheet } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { isAndroidWeb, isChromeIOS, isIOSWeb } from '@/utils/browser';
import { getInstallState, promptInstall, subscribeInstall, type InstallState } from '@/utils/install-prompt';
import { showToast } from '@/utils/toast';

/**
 * Guia para pôr o Confere no ecrã principal (versão web). A maioria das pessoas abre o site no
 * browser e não sabe que o pode instalar: o cartão no Início explica-o em poucos passos.
 */

type IconName = keyof typeof Ionicons.glyphMap;

const DISMISS_KEY = '@confere:installCardDismissedAt';
/** "Agora não" esconde o cartão do Início durante este tempo (continua em "Mais"). */
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

/** Se a versão web pode ser instalada aqui, e como. */
export function useInstallState(): InstallState {
  return useSyncExternalStore(subscribeInstall, getInstallState, () => 'hidden');
}

interface Step {
  icon: IconName;
  text: string;
}

function stepsForThisPhone(): { where: string; steps: Step[]; note?: string } {
  const voiceNote =
    'No iPhone, a voz do modo inteligente pode falhar na app do ecrã principal. Se isso acontecer, usa o Confere no Chrome.';
  if (isIOSWeb() && isChromeIOS()) {
    return {
      where: 'No Chrome do iPhone',
      steps: [
        { icon: 'share-outline', text: 'Toca no botão Partilhar (o quadrado com a seta), ao lado do endereço.' },
        { icon: 'add-circle-outline', text: 'Escolhe «Adicionar ao ecrã principal». Se não aparecer, toca em «Mais» primeiro.' },
        { icon: 'checkmark-circle-outline', text: 'Toca em «Adicionar». O Confere fica no ecrã principal.' },
      ],
      note: voiceNote,
    };
  }
  if (isIOSWeb()) {
    return {
      where: 'No Safari do iPhone',
      steps: [
        { icon: 'share-outline', text: 'Toca no botão Partilhar (o quadrado com a seta), em baixo.' },
        { icon: 'add-circle-outline', text: 'Desce a lista e escolhe «Adicionar ao ecrã principal».' },
        { icon: 'checkmark-circle-outline', text: 'Toca em «Adicionar», em cima. O Confere fica no ecrã principal.' },
      ],
      note: voiceNote,
    };
  }
  if (isAndroidWeb()) {
    return {
      where: 'No Chrome do Android',
      steps: [
        { icon: 'ellipsis-vertical', text: 'Toca nos três pontos (⋮), no canto de cima.' },
        { icon: 'add-circle-outline', text: 'Escolhe «Instalar app» ou «Adicionar ao ecrã principal».' },
        { icon: 'checkmark-circle-outline', text: 'Toca em «Instalar». O Confere fica junto das outras apps.' },
      ],
    };
  }
  return {
    where: 'No computador',
    steps: [
      { icon: 'desktop-outline', text: 'Na barra do endereço, toca no ícone de instalar (um ecrã com uma seta).' },
      { icon: 'checkmark-circle-outline', text: 'Confirma em «Instalar».' },
    ],
  };
}

/** Os passos para pôr o Confere no ecrã principal, para o telemóvel/browser de quem está a ler. */
export function InstallSteps({ lead, showNote = true }: { lead?: string; showNote?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const guide = stepsForThisPhone();
  return (
    <View style={styles.guide}>
      {lead ? <Text style={styles.lead}>{lead}</Text> : null}
      <Text style={styles.where}>{guide.where}</Text>
      {guide.steps.map((step, index) => (
        <View key={step.text} style={styles.step}>
          <View style={styles.stepNumber}>
            <Text style={styles.stepNumberText}>{index + 1}</Text>
          </View>
          <Ionicons name={step.icon} size={22} color={theme.colors.primary} />
          <Text style={styles.stepText}>{step.text}</Text>
        </View>
      ))}
      {showNote && guide.note ? (
        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={20} color={theme.colors.textMuted} />
          <Text style={styles.noteText}>{guide.note}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** Folha com os passos para o telemóvel/browser de quem está a ler (e o botão directo, se houver). */
export function InstallAppSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const state = useInstallState();

  const install = async () => {
    const accepted = await promptInstall();
    onClose();
    if (accepted) showToast('O Confere ficou no ecrã principal.', { tone: 'success' });
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Pôr o Confere no ecrã principal"
      subtitle="Abre com um toque, como as outras apps, sem procurar o site."
      footer={
        state === 'prompt' ? (
          <Button title="Instalar agora" icon="download-outline" onPress={() => void install()} />
        ) : (
          <Button title="Percebi" variant="secondary" onPress={onClose} />
        )
      }
    >
      {visible ? <InstallSteps lead={state === 'prompt' ? 'Toca em «Instalar agora». Também podes fazer assim:' : undefined} /> : null}
    </Sheet>
  );
}

/** Cartão em destaque no Início, só na versão web aberta no browser. */
export function InstallAppCard() {
  const state = useInstallState();
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const [dismissed, setDismissed] = useState(true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (state === 'hidden') return;
    void AsyncStorage.getItem(DISMISS_KEY)
      .then((value) => setDismissed(!!value && Date.now() - Number(value) < DISMISS_MS))
      .catch(() => setDismissed(false));
  }, [state]);

  if (state === 'hidden' || (dismissed && !open)) return null;

  const dismiss = () => {
    setDismissed(true);
    void AsyncStorage.setItem(DISMISS_KEY, String(Date.now())).catch(() => {});
    showToast('Podes ver estes passos em «Mais».');
  };

  return (
    <>
      {dismissed ? null : (
        <View style={styles.card}>
          <Pressable
            onPress={() => setOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Instala o Confere no telemóvel. Ver como"
            style={({ pressed }) => [styles.cardMain, pressed && styles.pressed]}
          >
            <View style={styles.cardIcon}>
              <Ionicons name="phone-portrait-outline" size={22} color={theme.colors.onPrimary} />
            </View>
            <View style={styles.cardTexts}>
              <Text style={styles.cardTitle}>Instala o Confere no telemóvel</Text>
              <Text style={styles.cardBody}>Fica no ecrã principal e abre com um toque. Vê como, em 3 passos.</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={theme.colors.primary} />
          </Pressable>
          <Pressable
            onPress={dismiss}
            accessibilityRole="button"
            accessibilityLabel="Agora não"
            hitSlop={6}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <Ionicons name="close" size={18} color={theme.colors.textMuted} />
          </Pressable>
        </View>
      )}
      <InstallAppSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderRadius: t.radius.lg,
      backgroundColor: t.colors.primarySoft,
      borderWidth: 1,
      borderColor: t.colors.primary,
      overflow: 'hidden',
    },
    cardMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.md,
      paddingRight: t.space.xs,
      minHeight: t.size.touch,
    },
    pressed: { opacity: 0.8 },
    cardIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: t.colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardTexts: { flex: 1, gap: 2 },
    cardTitle: { ...t.type.bodyStrong, color: t.colors.primary },
    cardBody: { ...t.type.footnote, color: t.colors.textMuted },
    close: { width: t.size.touch, height: t.size.touch, alignItems: 'center', justifyContent: 'center' },
    guide: { gap: t.space.sm },
    lead: { ...t.type.footnote, color: t.colors.textMuted },
    where: { ...t.type.footnote, fontWeight: '700', color: t.colors.textMuted, textTransform: 'uppercase' },
    step: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.sm,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surfaceMuted,
    },
    stepNumber: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: t.colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepNumberText: { ...t.type.footnote, fontWeight: '800', color: t.colors.onPrimary },
    stepText: { ...t.type.body, color: t.colors.text, flex: 1 },
    note: { flexDirection: 'row', gap: t.space.xs, alignItems: 'flex-start', paddingTop: t.space.xs },
    noteText: { ...t.type.footnote, color: t.colors.textMuted, flex: 1 },
  });
