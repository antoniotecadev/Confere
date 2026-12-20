/**
 * Painel de administração: acesso aos módulos de gestão, com contadores de pendentes em tempo real.
 */

import { AdminMessagesService } from '@/services/AdminMessagesService';
import { AdminPaymentsService } from '@/services/AdminPaymentsService';
import { AuditLogService } from '@/services/AuditLogService';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import React, { useEffect, useRef, useState, type ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppHeader, Badge, Button, Card, ListItem, Screen, SectionHeader } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { ROUTES } from '@/utils/routes';
import { ADMIN_MAX_WIDTH, useAdmin } from './_layout';

type ModuleId = 'payments' | 'users' | 'messages' | 'audit';

const MODULES: {
  id: ModuleId;
  title: string;
  description: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  route: Href;
}[] = [
  {
    id: 'payments',
    title: 'Pagamentos',
    description: 'Aprovar ou recusar comprovativos pendentes',
    icon: 'card-outline',
    route: '/admin/payments',
  },
  {
    id: 'users',
    title: 'Utilizadores',
    description: 'Activar, desactivar e alterar planos',
    icon: 'people-outline',
    route: '/admin/users',
  },
  {
    id: 'messages',
    title: 'Mensagens',
    description: 'Responder ao "Fala connosco"',
    icon: 'chatbubbles-outline',
    route: '/admin/messages',
  },
  {
    id: 'audit',
    title: 'Auditoria',
    description: 'Histórico de todas as acções dos admins',
    icon: 'document-text-outline',
    route: '/admin/audit',
  },
];

const greetingFor = (hour: number) => (hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite');

export default function AdminDashboard() {
  const t = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { adminUser, logout } = useAdmin();
  const [greeting] = useState(() => greetingFor(new Date().getHours()));
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingMessages, setPendingMessages] = useState(0);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const unsubMsgRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    // Registar visita ao painel
    if (adminUser) {
      AuditLogService.log({
        action: 'user_view',
        adminEmail: adminUser.email ?? '',
        adminUid: adminUser.uid,
        details: { screen: 'dashboard' },
      });
    }

    // Contagem de pagamentos pendentes em tempo real
    unsubscribeRef.current = AdminPaymentsService.subscribeToPayments((payments) => {
      setPendingCount(AdminPaymentsService.countPending(payments));
    });

    // Contagem de mensagens pendentes em tempo real
    unsubMsgRef.current = AdminMessagesService.subscribeToMessages((msgs) => {
      setPendingMessages(AdminMessagesService.countPending(msgs));
    });

    return () => {
      unsubscribeRef.current?.();
      unsubMsgRef.current?.();
    };
    // Só ao abrir o painel (como antes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const adminName = adminUser?.email?.split('@')[0] ?? 'Admin';

  const badges: Record<ModuleId, number> = {
    payments: pendingCount,
    users: 0,
    messages: pendingMessages,
    audit: 0,
  };

  return (
    <Screen
      contentStyle={styles.content}
      header={
        <AppHeader
          title={`${greeting}, ${adminName}`}
          subtitle={adminUser?.email ?? undefined}
          back
          backFallback={ROUTES.more}
          large
        />
      }
    >
      <Card style={styles.notice}>
        <View style={styles.noticeRow}>
          <Ionicons name="shield-checkmark-outline" size={22} color={t.colors.primary} />
          <Text style={styles.noticeText}>
            Todas as acções ficam registadas com o teu email e dispositivo para auditoria.
          </Text>
        </View>
      </Card>

      <SectionHeader title="Módulos de gestão" />
      <Card padding="none">
        {MODULES.map((mod, index) => {
          const count = badges[mod.id];
          return (
            <ListItem
              key={mod.id}
              icon={mod.icon}
              title={mod.title}
              subtitle={mod.description}
              trailing={count > 0 ? <Badge label={`${count} pendente${count !== 1 ? 's' : ''}`} tone="warning" /> : undefined}
              divider={index < MODULES.length - 1}
              onPress={() => router.push(mod.route)}
            />
          );
        })}
      </Card>

      <Button title="Terminar sessão" icon="log-out-outline" variant="dangerGhost" onPress={logout} />

      <Text style={styles.version}>Confere Admin · v1.0</Text>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    content: { width: '100%', maxWidth: ADMIN_MAX_WIDTH, alignSelf: 'center' },
    notice: { backgroundColor: t.colors.surfaceMuted, borderWidth: 0, boxShadow: 'none' },
    noticeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: t.space.sm },
    noticeText: { ...t.type.footnote, color: t.colors.textMuted, flex: 1 },
    version: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center' },
  });
