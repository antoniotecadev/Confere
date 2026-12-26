/**
 * Painel de administração: indicadores (cada um abre a lista filtrada) e acesso aos módulos,
 * com contadores de pendentes em tempo real.
 */

import { AdminClientsService, type AdminIndicators } from '@/services/AdminClientsService';
import { AdminMessagesService } from '@/services/AdminMessagesService';
import { AdminPaymentsService } from '@/services/AdminPaymentsService';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import React, { useEffect, useRef, useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { AppHeader, Badge, Button, Card, ListItem, Screen, SectionHeader } from '@/components/ui';
import { LOW_BALANCE } from '@/constants/credits';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { formatKz } from '@/utils/price';
import { ROUTES } from '@/utils/routes';
import { ADMIN_MAX_WIDTH, useAdmin } from './_layout';

type ModuleId = 'payments' | 'clients' | 'users' | 'messages' | 'audit';
type IconName = ComponentProps<typeof Ionicons>['name'];

/** Indicadores do Início: valor, legenda e para onde levam. */
function indicatorTiles(i: AdminIndicators): {
  key: string;
  value: string;
  label: string;
  icon: IconName;
  tone?: 'danger' | 'warning' | 'success';
  route: Href;
}[] {
  return [
    { key: 'month', value: String(i.monthCompras), label: 'Compras carregadas este mês', icon: 'wallet-outline', route: '/admin/payments' },
    { key: 'revenue', value: formatKz(i.monthRevenue), label: 'Receita este mês', icon: 'cash-outline', tone: 'success', route: '/admin/payments' },
    { key: 'pending', value: String(i.pending), label: 'Pagamentos pendentes', icon: 'time-outline', tone: i.pending ? 'warning' : undefined, route: '/admin/payments' },
    { key: 'adjusted', value: String(i.monthAdjusted), label: 'Carregados com ajuste este mês', icon: 'git-compare-outline', route: '/admin/audit' },
    { key: 'bought', value: String(i.boughtThisWeek), label: 'Clientes que fizeram compras esta semana', icon: 'cart-outline', route: '/admin/clients?filtro=all' },
    { key: 'new', value: String(i.newThisWeek), label: 'Começaram a usar esta semana', icon: 'person-add-outline', route: '/admin/clients?filtro=all' },
    { key: 'low', value: String(i.low), label: `Saldo baixo (${LOW_BALANCE} ou menos)`, icon: 'battery-half-outline', tone: i.low ? 'warning' : undefined, route: '/admin/clients?filtro=low' },
    { key: 'empty', value: String(i.empty), label: 'Sem saldo', icon: 'battery-dead-outline', route: '/admin/clients?filtro=empty' },
    { key: 'suspended', value: String(i.suspended), label: 'Contas suspensas', icon: 'ban-outline', tone: i.suspended ? 'danger' : undefined, route: '/admin/clients?filtro=suspended' },
    { key: 'legacy', value: String(i.legacy), label: 'Com plano antigo activo', icon: 'diamond-outline', route: '/admin/clients?filtro=legacy' },
  ];
}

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
    id: 'clients',
    title: 'Clientes',
    description: 'Lista com filtros: saldo, suspensos, plano antigo',
    icon: 'people-outline',
    route: '/admin/clients',
  },
  {
    id: 'users',
    title: 'Ficha do cliente',
    description: 'Procurar por ID: saldo, suspender, transferir, histórico',
    icon: 'person-circle-outline',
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
  const [indicators, setIndicators] = useState<AdminIndicators | null>(null);
  const [indicatorsState, setIndicatorsState] = useState<'loading' | 'ok' | 'error'>('loading');

  const loadIndicators = () => {
    setIndicatorsState('loading');
    AdminClientsService.indicators().then(
      (value) => {
        setIndicators(value);
        setIndicatorsState('ok');
      },
      (error) => {
        console.error('[AdminDashboard] Erro nos indicadores:', error);
        setIndicatorsState('error');
      }
    );
  };

  useEffect(() => {
    let alive = true;
    AdminClientsService.indicators().then(
      (value) => {
        if (!alive) return;
        setIndicators(value);
        setIndicatorsState('ok');
      },
      (error) => {
        console.error('[AdminDashboard] Erro nos indicadores:', error);
        if (alive) setIndicatorsState('error');
      }
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    // Contagem de TODOS os pagamentos pendentes, em tempo real
    // (as entradas no painel já ficam registadas no login; não se regista cada visita)
    unsubscribeRef.current = AdminPaymentsService.subscribeToPending((payments) => setPendingCount(payments.length));

    // Contagem de mensagens pendentes em tempo real
    unsubMsgRef.current = AdminMessagesService.subscribeToMessages((msgs) => {
      setPendingMessages(AdminMessagesService.countPending(msgs));
    });

    return () => {
      unsubscribeRef.current?.();
      unsubMsgRef.current?.();
    };
  }, []);

  const adminName = adminUser?.email?.split('@')[0] ?? 'Admin';

  const badges: Record<ModuleId, number> = {
    payments: pendingCount,
    clients: 0,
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

      <View style={styles.indicatorsHeader}>
        <SectionHeader title="Indicadores" />
        <Button
          title="Actualizar"
          icon="refresh"
          variant="ghost"
          size="small"
          onPress={loadIndicators}
          loading={indicatorsState === 'loading' && !!indicators}
        />
      </View>
      {indicators ? (
        <View style={styles.grid}>
          {indicatorTiles(indicators).map((tile) => {
            const color =
              tile.tone === 'danger'
                ? t.colors.danger
                : tile.tone === 'warning'
                  ? t.colors.warning
                  : tile.tone === 'success'
                    ? t.colors.success
                    : t.colors.text;
            return (
              <Pressable
                key={tile.key}
                onPress={() => router.push(tile.route)}
                accessibilityRole="button"
                accessibilityLabel={`${tile.label}: ${tile.value}`}
                style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
              >
                <Ionicons name={tile.icon} size={18} color={t.colors.textMuted} />
                <Text style={[styles.tileValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>
                  {tile.value}
                </Text>
                <Text style={styles.tileLabel} numberOfLines={2}>
                  {tile.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : indicatorsState === 'error' ? (
        <Card>
          <Text style={styles.noticeText}>
            Não foi possível ler os indicadores. Confirma a internet e se as regras novas do Firebase estão publicadas.
          </Text>
          <Button title="Tentar de novo" icon="refresh" variant="secondary" onPress={loadIndicators} />
        </Card>
      ) : (
        <ActivityIndicator color={t.colors.primary} accessibilityLabel="A carregar os indicadores" />
      )}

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
    indicatorsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm },
    tile: {
      flexGrow: 1,
      flexBasis: 150,
      minHeight: 104,
      gap: 4,
      padding: t.space.md,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
    },
    tilePressed: { opacity: 0.7 },
    tileValue: { ...t.type.title },
    tileLabel: { ...t.type.caption, color: t.colors.textMuted },
    version: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center' },
  });
