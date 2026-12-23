/**
 * Admin — gestão de utilizadores.
 *
 * - Pesquisa por ID de utilizador
 * - Saldo de compras; ajustar à mão (somar ou tirar, com motivo)
 * - Transferir o saldo (e o plano antigo) para outro telefone (o ID novo do cliente)
 * - Antigo plano por período: data de fim, dias restantes; activar / estender / desactivar
 * - Dispositivo e histórico de pagamentos do utilizador
 */

import {
  AdminUserData,
  AdminUserPayment,
  AdminUsersService,
} from '@/services/AdminUsersService';
import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { Alert, Keyboard, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  EmptyState,
  ListItem,
  Screen,
  SectionHeader,
  Sheet,
  TextField,
} from '@/components/ui';
import { FREE_PURCHASES, purchasesLabel } from '@/constants/credits';
import { PLANS } from '@/constants/plans';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { formatKz } from '@/utils/price';
import { showToast } from '@/utils/toast';
import { ADMIN_MAX_WIDTH, useAdmin } from './_layout';

// Mesmos planos e preços do ecrã Premium (constants/plans.ts)
const PLAN_OPTIONS = PLANS.map((plan) => ({ label: plan.label, days: plan.durationDays, price: plan.price }));

const PAYMENT_STATUS = {
  approved: { label: 'Aprovado', tone: 'success' },
  rejected: { label: 'Rejeitado', tone: 'danger' },
  pending: { label: 'Pendente', tone: 'warning' },
} as const;

// ─────────────────────────────────────────────────────────────────────────────
export default function AdminUsersScreen() {
  const t = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { adminUser } = useAdmin();

  const [searchId, setSearchId] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [userData, setUserData] = useState<AdminUserData | null>(null);
  const [payments, setPayments] = useState<AdminUserPayment[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  // Folha de activação / alteração de plano
  const [planModal, setPlanModal] = useState(false);
  const [selectedDays, setSelectedDays] = useState(30);

  // Folha de ajuste do saldo
  const [creditModal, setCreditModal] = useState(false);
  const [creditDelta, setCreditDelta] = useState('');
  const [creditReason, setCreditReason] = useState('');

  // Folha de transferência para outro telefone
  const [transferModal, setTransferModal] = useState(false);
  const [transferTo, setTransferTo] = useState('');

  // ── Pesquisar utilizador ──────────────────────────────────────────────────
  const handleSearch = async (idToFind?: string) => {
    const id = (idToFind ?? searchId).trim();
    if (!id) return;

    Keyboard.dismiss();
    setIsSearching(true);
    setUserData(null);
    setPayments([]);
    setNotFound(false);

    let user: AdminUserData | null;
    let userPayments: AdminUserPayment[];
    try {
      [user, userPayments] = await Promise.all([
        AdminUsersService.getUserById(id),
        AdminUsersService.getUserPayments(id),
      ]);
    } catch (error) {
      console.error('[AdminUsers] Erro na pesquisa:', error);
      setIsSearching(false);
      showToast('Não foi possível pesquisar. Confirma se tens internet (dados móveis ou Wi-Fi) e tenta outra vez.', {
        tone: 'danger',
      });
      return;
    }

    setIsSearching(false);

    // Só pagou (ainda sem perfil Premium): mostra na mesma, para se poder activar
    if (!user && !userPayments.length) {
      setNotFound(true);
      return;
    }

    setUserData(
      user ?? { userId: id, isPremium: false, status: null, expiresAt: null, paymentMethod: null, updatedAt: null, remaining: null }
    );
    setPayments(userPayments);
  };

  // ── Activar / estender Premium ─────────────────────────────────────────────
  const handleActivatePlan = () => {
    // Com um pagamento à espera, o certo é aprová-lo (fica registado com o valor pago)
    if (payments[0]?.status === 'pending') {
      showToast('Este utilizador tem um pagamento pendente: aprova-o em Pagamentos.', { tone: 'danger' });
      return;
    }

    const plan = PLAN_OPTIONS.find((p) => p.days === selectedDays)!;
    const action = userData?.isPremium ? 'Estender Premium' : 'Activar Premium';

    const detailMsg = userData?.isPremium
      ? `A expiração actual é estendida em ${plan.label}.`
      : `O Premium fica activo durante ${plan.label}.`;

    Alert.alert(`${action}?`, `Utilizador: ...${searchId.slice(-8)}\nPlano: ${plan.label}\n\n${detailMsg}`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: action,
        onPress: async () => {
          setPlanModal(false);
          setIsProcessing(true);

          const result = await AdminUsersService.activatePremium(
            searchId.trim(),
            selectedDays,
            adminUser?.email ?? 'unknown',
            adminUser?.uid ?? 'unknown'
          );

          setIsProcessing(false);

          if (result.success) {
            showToast(`Premium ${userData?.isPremium ? 'estendido' : 'activado'}`, { tone: 'success' });
            handleSearch(); // actualizar os dados
          } else {
            showToast(result.message ?? 'A operação falhou.', { tone: 'danger' });
          }
        },
      },
    ]);
  };

  // ── Transferir para outro telefone ─────────────────────────────────────────
  const runTransfer = async (fromId: string, toId: string) => {
    setTransferModal(false);
    setIsProcessing(true);
    const result = await AdminUsersService.transferPremium(
      fromId,
      toId,
      adminUser?.email ?? 'unknown',
      adminUser?.uid ?? 'unknown'
    );
    setIsProcessing(false);
    if (!result.success) {
      showToast(result.message ?? 'A operação falhou.', { tone: 'danger' });
      return;
    }
    showToast(
      `${result.moved ? `${purchasesLabel(result.moved)} transferidas` : 'Plano transferido'}. O cliente só precisa de abrir a app no telefone novo.`,
      { tone: 'success', duration: 6000 }
    );
    // Mostra já o telefone novo, com o Premium
    setTransferTo('');
    setSearchId(toId);
    void handleSearch(toId);
  };

  const handleTransfer = async () => {
    const fromId = searchId.trim();
    const toId = transferTo.trim();
    if (!AdminUsersService.isValidUserId(toId)) {
      showToast('O ID novo não é válido. Cola-o tal como o cliente o enviou.', { tone: 'danger' });
      return;
    }
    if (toId === fromId) {
      showToast('O ID novo é igual ao actual.', { tone: 'danger' });
      return;
    }

    // O telefone novo já abriu a app com internet? (fica registado o início do teste grátis)
    let known = true;
    try {
      const [user, userPayments] = await Promise.all([
        AdminUsersService.getUserById(toId),
        AdminUsersService.getUserPayments(toId),
      ]);
      known = !!user || userPayments.length > 0;
    } catch {
      showToast('Não foi possível confirmar o ID novo. Confirma se tens internet e tenta outra vez.', { tone: 'danger' });
      return;
    }

    const until = AdminUsersService.formatExpiry(userData?.expiresAt ?? null);
    const balance = userData?.remaining ?? 0;
    const what = [
      balance > 0 ? `as ${purchasesLabel(balance)} do saldo` : null,
      isPremiumActive ? `o plano ilimitado até ${until}` : null,
    ]
      .filter(Boolean)
      .join(' e ');
    const message =
      `De: ...${fromId.slice(-8)}\nPara: ...${toId.slice(-8)}\n\n` +
      `O telefone novo recebe ${what}. O antigo fica sem nada.` +
      (known
        ? ''
        : '\n\nAtenção: este ID nunca apareceu no Confere. Confirma com o cliente que está bem escrito.');
    Alert.alert('Transferir para o telefone novo?', message, [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Transferir', onPress: () => void runTransfer(fromId, toId) },
    ]);
  };

  // ── Ajustar o saldo ────────────────────────────────────────────────────────
  const deltaValue = Number(creditDelta.replace(/[^\d-]/g, '')) || 0;
  const handleAdjustCredits = async () => {
    if (!deltaValue || !creditReason.trim()) return;
    Keyboard.dismiss();
    setIsProcessing(true);
    const result = await AdminUsersService.adjustCredits(
      searchId.trim(),
      deltaValue,
      creditReason.trim(),
      adminUser?.email ?? 'unknown',
      adminUser?.uid ?? 'unknown'
    );
    setIsProcessing(false);
    if (!result.success) {
      showToast(result.message ?? 'A operação falhou.', { tone: 'danger' });
      return;
    }
    setCreditModal(false);
    setCreditDelta('');
    setCreditReason('');
    showToast(`Saldo actualizado: ${purchasesLabel(result.remaining ?? 0)}.`, { tone: 'success' });
    void handleSearch();
  };

  // ── Desactivar Premium ─────────────────────────────────────────────────────
  const handleDeactivate = () => {
    Alert.alert(
      'Desactivar Premium?',
      `Utilizador: ...${searchId.trim().slice(-8)}\n\nO acesso é removido imediatamente.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Desactivar',
          style: 'destructive',
          onPress: async () => {
            setIsProcessing(true);
            const result = await AdminUsersService.deactivatePremium(
              searchId.trim(),
              adminUser?.email ?? 'unknown',
              adminUser?.uid ?? 'unknown'
            );
            setIsProcessing(false);

            if (result.success) {
              showToast('Premium desactivado', { tone: 'success' });
              handleSearch();
            } else {
              showToast(result.message ?? 'A operação falhou.', { tone: 'danger' });
            }
          },
        },
      ]
    );
  };

  // ─────────────────────────────────────────────────────────────────────────
  const daysLeft = userData ? AdminUsersService.daysRemaining(userData.expiresAt) : null;
  const isPremiumActive = !!(userData?.isPremium && daysLeft !== null && daysLeft > 0);
  const daysColor =
    daysLeft === null ? t.colors.text : daysLeft > 7 ? t.colors.success : daysLeft > 0 ? t.colors.warning : t.colors.danger;
  const device = payments[0]?.deviceInfo;
  const balance = userData ? (userData.remaining ?? FREE_PURCHASES) : 0;

  return (
    <Screen
      contentStyle={styles.content}
      header={<AppHeader title="Utilizadores" back backFallback="/admin" />}
    >
      {/* Pesquisa */}
      <Card>
        <TextField
          label="ID do utilizador"
          icon="search"
          placeholder="Cola aqui o ID do utilizador..."
          helper="O ID é criado automaticamente no primeiro acesso do utilizador."
          value={searchId}
          onChangeText={setSearchId}
          onSubmitEditing={() => handleSearch()}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
        />
        <Button
          title="Pesquisar"
          icon="search"
          onPress={() => handleSearch()}
          disabled={!searchId.trim()}
          loading={isSearching}
        />
      </Card>

      {notFound && (
        <EmptyState icon="person-remove-outline" title="Utilizador não encontrado" message="Verifica se o ID está correcto." />
      )}

      {userData && (
        <>
          {/* Utilizador */}
          <Card padding="none">
            <View style={styles.userHeader}>
              <View style={styles.avatar}>
                <Ionicons name="person" size={26} color={t.colors.primary} />
              </View>
              <View style={styles.userInfo}>
                <Text style={styles.userId} numberOfLines={1} selectable>
                  {userData.userId}
                </Text>
                <Badge
                  label={isPremiumActive ? 'Plano ilimitado activo' : `Saldo: ${purchasesLabel(balance)}`}
                  tone={isPremiumActive ? 'success' : balance > 0 ? 'primary' : 'danger'}
                />
              </View>
            </View>

            <ListItem
              icon="wallet-outline"
              title="Saldo de compras"
              subtitle={userData.remaining === null ? `Ainda não abriu a app com internet: começa com ${FREE_PURCHASES} grátis` : undefined}
              trailing={<Text style={styles.strongValue}>{balance}</Text>}
              divider
            />

            {userData.expiresAt ? (
              <ListItem
                icon="calendar-outline"
                title="Expira a"
                trailing={AdminUsersService.formatExpiry(userData.expiresAt)}
                divider
              />
            ) : null}

            {daysLeft !== null && userData.expiresAt ? (
              <ListItem
                icon="hourglass-outline"
                title="Dias restantes"
                trailing={
                  <Text style={[styles.strongValue, { color: daysColor }]}>
                    {daysLeft > 0 ? `${daysLeft} dias` : 'Expirado'}
                  </Text>
                }
                divider
              />
            ) : null}

            {userData.paymentMethod ? (
              <ListItem icon="card-outline" title="Método" trailing={userData.paymentMethod} divider />
            ) : null}

            <View style={styles.transferRow}>
              <Button
                title="Ajustar saldo"
                icon="wallet-outline"
                variant="secondary"
                onPress={() => setCreditModal(true)}
                disabled={isProcessing}
              />
              {isPremiumActive || (userData.remaining ?? 0) > 0 ? (
                <Button
                  title="Transferir para outro telefone"
                  icon="phone-portrait-outline"
                  variant="secondary"
                  onPress={() => setTransferModal(true)}
                  disabled={isProcessing}
                />
              ) : null}
            </View>

            <View style={styles.actionsRow}>
              {isPremiumActive && (
                <Button
                  title="Desactivar"
                  icon="close-circle-outline"
                  variant="dangerGhost"
                  onPress={handleDeactivate}
                  disabled={isProcessing}
                  style={styles.actionBtn}
                />
              )}
              <Button
                title={isPremiumActive ? 'Estender plano ilimitado' : 'Dar plano ilimitado'}
                icon="add-circle-outline"
                variant="ghost"
                onPress={() => setPlanModal(true)}
                loading={isProcessing}
                style={styles.actionBtn}
              />
            </View>
          </Card>

          {/* Dispositivo do utilizador */}
          {device && (
            <Card padding="none">
              <ListItem
                icon="phone-portrait-outline"
                title={device.deviceName ?? '—'}
                subtitle={device.model ?? '—'}
                divider
              />
              <View style={styles.deviceGrid}>
                <View style={styles.deviceGridItem}>
                  <Text style={styles.gridLabel}>Marca</Text>
                  <Text style={styles.gridValue}>{device.brand ?? '—'}</Text>
                </View>
                <View style={styles.deviceGridItem}>
                  <Text style={styles.gridLabel}>Sistema</Text>
                  <Text style={styles.gridValue}>{device.osVersion ?? '—'}</Text>
                </View>
                <View style={styles.deviceGridItem}>
                  <Text style={styles.gridLabel}>App</Text>
                  <Text style={styles.gridValue}>v{device.appVersion ?? '—'}</Text>
                </View>
              </View>
              {device.deviceId ? (
                <View style={styles.deviceIdRow}>
                  <Ionicons name="finger-print-outline" size={16} color={t.colors.textSubtle} />
                  <Text style={styles.deviceIdText} numberOfLines={1} selectable>
                    {device.deviceId}
                  </Text>
                </View>
              ) : null}
            </Card>
          )}

          {/* Histórico de pagamentos */}
          {payments.length > 0 ? (
            <>
              <SectionHeader title={`Histórico de pagamentos (${payments.length})`} />
              <Card padding="none">
                {payments.map((item, index) => {
                  const status =
                    PAYMENT_STATUS[item.status as keyof typeof PAYMENT_STATUS] ?? PAYMENT_STATUS.pending;
                  const date = item.createdAt
                    ? new Date(item.createdAt).toLocaleString('pt-AO', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })
                    : '—';
                  return (
                    <ListItem
                      key={item.id}
                      title={`${
                        item.compras
                          ? item.creditedCompras !== undefined && item.creditedCompras !== item.compras
                            ? `${purchasesLabel(item.creditedCompras)} (pediu ${item.compras})`
                            : purchasesLabel(item.compras)
                          : `Plano ${AdminUsersService.formatDuration(item.durationDays ?? 30)}`
                      } — ${formatKz(item.amount)}`}
                      subtitle={item.rejectReason ? `${date} · Motivo: ${item.rejectReason}` : date}
                      trailing={<Badge label={status.label} tone={status.tone} />}
                      divider={index < payments.length - 1}
                    />
                  );
                })}
              </Card>
            </>
          ) : (
            <EmptyState icon="receipt-outline" title="Sem pagamentos registados" />
          )}
        </>
      )}

      {/* Transferir para outro telefone */}
      <Sheet
        visible={transferModal}
        onClose={() => setTransferModal(false)}
        title="Transferir para outro telefone"
        subtitle="Para quando o cliente muda de telefone, limpa os dados, ou no iPhone carregou no Safari e depois instalou a app."
        footer={
          <>
            <Button
              title="Continuar"
              icon="arrow-forward"
              onPress={handleTransfer}
              disabled={!transferTo.trim()}
            />
            <Button title="Cancelar" variant="ghost" onPress={() => setTransferModal(false)} />
          </>
        }
      >
        <TextField
          label="ID do telefone novo"
          icon="phone-portrait-outline"
          placeholder="Cola aqui o ID novo..."
          helper="No telefone novo, o cliente abre o Confere e vê o ID em «As minhas compras» → «O teu ID»."
          value={transferTo}
          onChangeText={setTransferTo}
          onSubmitEditing={handleTransfer}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
        />
      </Sheet>

      {/* Ajustar o saldo */}
      <Sheet
        visible={creditModal}
        onClose={() => setCreditModal(false)}
        title="Ajustar saldo"
        subtitle={`Saldo actual: ${purchasesLabel(balance)}`}
        footer={
          <>
            <Button
              title={
                deltaValue > 0
                  ? `Adicionar ${purchasesLabel(deltaValue)}`
                  : deltaValue < 0
                    ? `Tirar ${purchasesLabel(-deltaValue)}`
                    : 'Ajustar'
              }
              icon="checkmark-outline"
              onPress={handleAdjustCredits}
              disabled={!deltaValue || !creditReason.trim()}
              loading={isProcessing}
            />
            <Button title="Cancelar" variant="ghost" onPress={() => setCreditModal(false)} />
          </>
        }
      >
        <View style={styles.sheetBody}>
          <TextField
            label="Compras a adicionar"
            placeholder="Ex.: 5 (ou -2 para tirar)"
            keyboardType="numbers-and-punctuation"
            value={creditDelta}
            onChangeText={(value) => setCreditDelta(value.replace(/[^\d-]/g, '').slice(0, 5))}
            helper={deltaValue ? `Fica com ${purchasesLabel(Math.max(0, balance + deltaValue))}.` : 'Usa um número negativo para tirar.'}
            autoFocus
          />
          <TextField
            label="Motivo"
            placeholder="Ex.: oferta, compensação, engano no carregamento"
            value={creditReason}
            onChangeText={setCreditReason}
            helper="Fica no registo de auditoria."
            maxLength={200}
          />
        </View>
      </Sheet>

      {/* Escolha do plano */}
      <Sheet
        visible={planModal}
        onClose={() => setPlanModal(false)}
        title={isPremiumActive ? 'Estender plano ilimitado' : 'Dar plano ilimitado'}
        subtitle={`Escolhe a duração a ${isPremiumActive ? 'adicionar' : 'activar'}:`}
        footer={
          <>
            <Button title="Confirmar" icon="diamond-outline" onPress={handleActivatePlan} />
            <Button title="Cancelar" variant="ghost" onPress={() => setPlanModal(false)} />
          </>
        }
      >
        <Card padding="none" style={styles.planList}>
          {PLAN_OPTIONS.map((opt, index) => {
            const active = selectedDays === opt.days;
            return (
              <ListItem
                key={opt.days}
                leading={
                  <Ionicons
                    name={active ? 'radio-button-on' : 'radio-button-off'}
                    size={24}
                    color={active ? t.colors.primary : t.colors.textSubtle}
                  />
                }
                title={opt.label}
                trailing={formatKz(opt.price)}
                chevron={false}
                onPress={() => setSelectedDays(opt.days)}
                divider={index < PLAN_OPTIONS.length - 1}
                style={active ? styles.planActive : undefined}
              />
            );
          })}
        </Card>
      </Sheet>
    </Screen>
  );
}

// ─── Estilos ──────────────────────────────────────────────────────────────────
const makeStyles = (t: Theme) =>
  StyleSheet.create({
    content: { width: '100%', maxWidth: ADMIN_MAX_WIDTH, alignSelf: 'center' },
    transferRow: { paddingHorizontal: t.space.md, paddingTop: t.space.md, gap: t.space.sm },
    sheetBody: { gap: t.space.md },

    userHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.sm,
      padding: t.space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.colors.divider,
    },
    avatar: {
      width: 52,
      height: 52,
      borderRadius: 26,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.primarySoft,
    },
    userInfo: { flex: 1, gap: t.space.xxs },
    userId: { ...t.type.bodyStrong, color: t.colors.text },
    strongValue: { ...t.type.bodyStrong },

    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, padding: t.space.md },
    actionBtn: { flex: 1, minWidth: 160 },

    deviceGrid: { flexDirection: 'row', padding: t.space.md, gap: t.space.sm },
    deviceGridItem: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
      padding: t.space.xs,
      borderRadius: t.radius.sm,
      backgroundColor: t.colors.surfaceMuted,
    },
    gridLabel: { ...t.type.caption, color: t.colors.textMuted },
    gridValue: { ...t.type.footnote, fontWeight: '600', color: t.colors.text, textAlign: 'center' },
    deviceIdRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.xs,
      paddingHorizontal: t.space.md,
      paddingBottom: t.space.md,
    },
    deviceIdText: { ...t.type.caption, color: t.colors.textSubtle, flex: 1 },

    planList: { borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border, boxShadow: 'none' },
    planActive: { backgroundColor: t.colors.primarySoft },
  });
