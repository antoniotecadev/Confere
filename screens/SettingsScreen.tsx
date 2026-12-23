import Constants from 'expo-constants';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Switch, View } from 'react-native';

import { InstallAppSheet } from '@/components/InstallApp';
import { AppHeader, Card, ListItem, Screen, SectionHeader, SkeletonList } from '@/components/ui';
import { purchasesLabel } from '@/constants/credits';
import { useAccess } from '@/hooks/use-access';
import { useTheme } from '@/hooks/use-theme';
import { useWebPushState } from '@/hooks/use-web-push';
import { BackupService } from '@/services/BackupService';
import { disableWebPush, enableWebPush, type WebPushState } from '@/services/WebPush';
import { ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';

type StorageStats = Awaited<ReturnType<typeof BackupService.getStorageStats>>;
type Busy = 'backup' | 'restore' | 'clear' | 'push' | null;

const PUSH_SUBTITLE: Record<Exclude<WebPushState, 'unavailable'>, string> = {
  on: 'Lembretes dos dias de compras e avisos dos carregamentos',
  off: 'Desligadas. Liga para receberes lembretes e avisos dos carregamentos',
  denied: 'Bloqueadas neste browser. Autoriza-as nas definições do site',
  install: 'Instala o Confere no ecrã principal para as receberes',
};

const SUPPORT_EMAIL = 'antonioteca@hotmail.com';
// Devolvido pelo BackupService quando a pessoa fecha o seletor de ficheiros: não é um erro a mostrar
const RESTORE_CANCELLED = 'Operação cancelada';

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 KB';
  const k = 1024;
  const sizes = ['bytes', 'KB', 'MB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${(Math.round((bytes / Math.pow(k, i)) * 10) / 10).toString().replace('.', ',')} ${sizes[i]}`;
}

export default function SettingsScreen() {
  const theme = useTheme();
  const access = useAccess();
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [pushState] = useWebPushState();
  const [installOpen, setInstallOpen] = useState(false);

  useEffect(() => {
    BackupService.getStorageStats().then(setStats);
  }, []);

  const spinner = (action: Exclude<Busy, null>) =>
    busy === action ? <ActivityIndicator color={theme.colors.primary} /> : undefined;

  const shareBackup = async (filePath: string) => {
    const shared = await BackupService.shareBackup(filePath);
    if (!shared) showToast('Não foi possível partilhar a cópia de segurança.', { tone: 'danger' });
  };

  const handleCreateBackup = async () => {
    if (busy) return;
    if (!stats || stats.cartsCount === 0) {
      showToast('Ainda não tens dados para guardar.');
      return;
    }

    setBusy('backup');
    try {
      const result = await BackupService.createBackup();
      if (result.success && Platform.OS === 'web') {
        showToast('Cópia de segurança descarregada', { tone: 'success' });
      } else if (result.success && result.filePath) {
        const filePath = result.filePath;
        showToast('Cópia de segurança criada', {
          tone: 'success',
          action: { label: 'Partilhar', onPress: () => shareBackup(filePath) },
        });
      } else {
        showToast(result.error || 'Não foi possível criar a cópia de segurança.', { tone: 'danger' });
      }
    } catch {
      showToast('Não foi possível criar a cópia de segurança.', { tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };

  const restoreBackup = async () => {
    setBusy('restore');
    try {
      const result = await BackupService.restoreBackup();
      if (result.success) {
        showToast(result.idRestored ? 'Dados e saldo de compras restaurados' : 'Dados restaurados', { tone: 'success' });
        router.replace(ROUTES.home as Href);
      } else if (result.error !== RESTORE_CANCELLED) {
        showToast(result.error || 'Não foi possível restaurar a cópia de segurança.', { tone: 'danger' });
      }
    } catch {
      showToast('Não foi possível restaurar a cópia de segurança.', { tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };

  const handleRestoreBackup = () => {
    if (busy) return;
    Alert.alert(
      'Restaurar cópia de segurança?',
      'Os dados que tens agora neste telemóvel vão ser substituídos pelos do ficheiro. Se a cópia for de outro telemóvel, o saldo de compras dela vem também.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Restaurar', style: 'destructive', onPress: restoreBackup },
      ]
    );
  };

  const clearAllData = async () => {
    setBusy('clear');
    try {
      const success = await BackupService.clearAllData();
      if (success) {
        showToast('Todos os dados foram apagados', { tone: 'success' });
        router.replace(ROUTES.home as Href);
      } else {
        showToast('Não foi possível apagar os dados.', { tone: 'danger' });
      }
    } catch {
      showToast('Não foi possível apagar os dados.', { tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };

  const handleClearAllData = () => {
    if (busy) return;
    Alert.alert(
      'Apagar todos os dados?',
      'Vais apagar para sempre todos os carrinhos, comparações e histórico deste telemóvel. Isto não se pode desfazer.\n\nSe quiseres guardar os dados, cria antes uma cópia de segurança.',
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Apagar tudo', style: 'destructive', onPress: clearAllData },
      ]
    );
  };

  const handleNotifications = async () => {
    if (busy || !pushState) return;
    if (pushState === 'install') {
      setInstallOpen(true);
      return;
    }
    if (pushState === 'denied') {
      showToast('Para as receberes, autoriza as notificações deste site nas definições do browser.');
      return;
    }
    setBusy('push');
    try {
      if (pushState === 'on') {
        await disableWebPush();
        showToast('Notificações desligadas');
      } else {
        // Primeiro passo: o pedido de autorização (tem de vir logo do toque)
        const result = await enableWebPush();
        if (result.ok) showToast('Notificações ligadas', { tone: 'success' });
        else if (result.message) showToast(result.message, { tone: 'danger' });
      }
    } finally {
      setBusy(null);
    }
  };

  const premiumSubtitle =
    access?.mode === 'unlimited'
      ? 'Plano ilimitado activo'
      : access?.pendingPayment
        ? 'Carregamento em validação'
        : access
          ? `Saldo: ${purchasesLabel(access.remaining)}`
          : 'Saldo e carregamentos';

  return (
    <Screen header={<AppHeader title="Definições" back backFallback={ROUTES.more as Href} />}>
      <SectionHeader title="Os teus dados" />
      {stats ? (
        <Card padding="none">
          <ListItem
            icon="cart-outline"
            title="Carrinhos"
            subtitle={formatBytes(stats.cartsSize)}
            trailing={String(stats.cartsCount)}
            divider
          />
          <ListItem
            icon="analytics-outline"
            title="Comparações"
            subtitle={formatBytes(stats.comparisonsSize)}
            trailing={String(stats.comparisonsCount)}
            divider
          />
          <ListItem
            icon="server-outline"
            title="Espaço usado"
            trailing={formatBytes(stats.cartsSize + stats.comparisonsSize)}
          />
        </Card>
      ) : (
        <SkeletonList rows={3} />
      )}

      <SectionHeader title="Cópia de segurança" />
      <Card padding="none">
        <ListItem
          icon="cloud-upload-outline"
          title="Criar cópia de segurança"
          subtitle="Guarda todos os dados num ficheiro"
          trailing={spinner('backup')}
          onPress={handleCreateBackup}
          divider
        />
        <ListItem
          icon="cloud-download-outline"
          title="Restaurar cópia de segurança"
          subtitle="Recupera os dados a partir de um ficheiro"
          trailing={spinner('restore')}
          onPress={handleRestoreBackup}
        />
      </Card>

      {pushState && pushState !== 'unavailable' ? (
        <>
          <SectionHeader title="Notificações" />
          <Card padding="none">
            <ListItem
              icon="notifications-outline"
              title="Receber notificações"
              subtitle={PUSH_SUBTITLE[pushState]}
              onPress={handleNotifications}
              chevron={pushState === 'install'}
              trailing={
                busy === 'push' ? (
                  spinner('push')
                ) : pushState === 'install' ? undefined : (
                  // Só visual: o toque é tratado pela linha inteira
                  <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
                    <Switch
                      value={pushState === 'on'}
                      trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
                      thumbColor="#FFFFFF"
                      // Na web o círculo ligado usa esta cor (o thumbColor só vale desligado)
                      {...(Platform.OS === 'web' ? { activeThumbColor: '#FFFFFF' } : null)}
                    />
                  </View>
                )
              }
            />
          </Card>
          <InstallAppSheet visible={installOpen} onClose={() => setInstallOpen(false)} />
        </>
      ) : null}

      <SectionHeader title="Conta" />
      <Card padding="none">
        <ListItem
          icon="wallet-outline"
          title="As minhas compras"
          subtitle={premiumSubtitle}
          onPress={() => router.push(ROUTES.premium as Href)}
          divider
        />
        <ListItem
          icon="trash-outline"
          title="Apagar todos os dados"
          subtitle="Remove para sempre carrinhos e histórico"
          trailing={spinner('clear')}
          onPress={handleClearAllData}
          destructive
        />
      </Card>

      <SectionHeader title="Sobre" />
      <Card padding="none">
        <ListItem icon="information-circle-outline" title="Versão" trailing={Constants.expoConfig?.version ?? '—'} divider />
        <ListItem icon="person-outline" title="Feito por" subtitle="António Teca, em Angola" divider />
        <ListItem
          icon="mail-outline"
          title="Email"
          subtitle={SUPPORT_EMAIL}
          onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
        />
      </Card>
    </Screen>
  );
}
