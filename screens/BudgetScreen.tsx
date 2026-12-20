import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  ListItem,
  Money,
  Screen,
  SectionHeader,
  SkeletonList,
  TextField,
} from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { BudgetService, type BudgetStats } from '@/services/BudgetService';
import { monthName } from '@/utils/date';
import { formatKz, parsePrice, priceToInput } from '@/utils/price';
import { ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';

type Level = 'primary' | 'warning' | 'danger';

export default function BudgetScreen() {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  // undefined = a carregar; null = sem orçamento este mês
  const [stats, setStats] = useState<BudgetStats | null | undefined>(undefined);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const budgetStats = await BudgetService.getBudgetStats();
    setStats(budgetStats);
    setAmount(budgetStats ? priceToInput(budgetStats.budget) : '');
    setError(null);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const save = async () => {
    const value = parsePrice(amount);
    if (value <= 0) {
      setError('Escreve um valor maior do que zero.');
      return;
    }
    setSaving(true);
    try {
      await BudgetService.setMonthlyBudget(value);
      await load();
      showToast(`Orçamento de ${monthName()}: ${formatKz(value)}`, { tone: 'success' });
    } catch (saveError) {
      console.error('Erro ao guardar orçamento:', saveError);
      showToast('Não foi possível guardar o orçamento.', { tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    Alert.alert('Remover orçamento?', `Deixas de ter orçamento para ${monthName()}. As tuas compras não são apagadas.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Remover',
        style: 'destructive',
        onPress: async () => {
          await BudgetService.removeBudget();
          await load();
          showToast('Orçamento removido');
        },
      },
    ]);
  };

  const header = <AppHeader title="Orçamento do mês" back backFallback={ROUTES.more} />;

  if (stats === undefined) {
    return (
      <Screen header={header}>
        <SkeletonList rows={3} />
      </Screen>
    );
  }

  return (
    <Screen
      header={header}
      footer={<Button title="Guardar orçamento" icon="checkmark" onPress={save} loading={saving} />}
    >
      {stats ? (
        <>
          <StatusCard stats={stats} />
          <DetailsCard stats={stats} />
        </>
      ) : (
        <View style={styles.intro}>
          <View style={styles.iconCircle}>
            <Ionicons name="wallet-outline" size={36} color={theme.colors.primary} />
          </View>
          <Text style={styles.introTitle} accessibilityRole="header">
            Ainda não tens orçamento para {monthName()}
          </Text>
          <Text style={styles.introText}>
            Diz quanto queres gastar este mês. O Confere soma as compras dos teus carrinhos e mostra-te quanto
            ainda podes gastar.
          </Text>
        </View>
      )}

      {stats ? <SectionHeader title="Alterar orçamento" /> : null}
      <TextField
        label={`Quanto queres gastar em ${monthName()}?`}
        variant="money"
        placeholder="Ex.: 150 000"
        value={amount}
        onChangeText={(text) => {
          setAmount(text);
          setError(null);
        }}
        error={error}
        returnKeyType="done"
        onSubmitEditing={save}
      />

      {stats ? <Button title="Remover orçamento" icon="trash-outline" variant="dangerGhost" onPress={remove} /> : null}
    </Screen>
  );
}

function levelOf(stats: BudgetStats): Level {
  if (stats.isOverBudget) return 'danger';
  return stats.percentage >= 80 ? 'warning' : 'primary';
}

function statusLabel(stats: BudgetStats): { label: string; tone: 'success' | 'warning' | 'danger' } {
  if (stats.isOverBudget) return { label: 'Orçamento ultrapassado', tone: 'danger' };
  if (stats.percentage >= 90) return { label: 'Quase no limite', tone: 'warning' };
  if (stats.percentage >= 80) return { label: 'Cuidado', tone: 'warning' };
  return { label: 'Dentro do orçamento', tone: 'success' };
}

/** O mesmo resumo do cartão do Início, com o estado do mês. */
function StatusCard({ stats }: { stats: BudgetStats }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const percentage = Math.max(0, Math.round(stats.percentage));
  const level = levelOf(stats);
  const color = { danger: theme.colors.danger, warning: theme.colors.warning, primary: theme.colors.primary }[level];
  const status = statusLabel(stats);
  const message = stats.isOverBudget
    ? `Passaste o orçamento em ${formatKz(Math.abs(stats.remaining))}`
    : `Ainda tens ${formatKz(stats.remaining)}${stats.daysRemaining > 0 ? ` · cerca de ${formatKz(Math.max(0, Math.floor(stats.suggestedDailyLimit)))} por dia` : ''}`;

  return (
    <Card>
      <View style={styles.row}>
        <Text style={styles.cardLabel}>Orçamento de {monthName()}</Text>
        <Text style={[styles.percent, { color }]}>{percentage}%</Text>
      </View>
      <View style={styles.amounts}>
        <Money value={stats.spent} size="title" />
        <Text style={styles.of}> de {formatKz(stats.budget)}</Text>
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={`Gastaste ${percentage}% do orçamento`}
      >
        <View style={[styles.fill, { width: `${Math.min(100, percentage)}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.message, level !== 'primary' && { color }]}>{message}</Text>
      <Badge label={status.label} tone={status.tone} />
    </Card>
  );
}

function DetailsCard({ stats }: { stats: BudgetStats }) {
  const theme = useTheme();
  const styles = useThemedStyles(makeStyles);
  const days = stats.daysRemaining;
  const daily = Math.max(0, stats.suggestedDailyLimit);

  let tip: string;
  if (stats.isOverBudget) {
    tip = 'Já gastaste mais do que o previsto. Tenta adiar as compras que não são urgentes até ao próximo mês.';
  } else if (days === 0) {
    tip = `Hoje é o último dia do mês. Ainda tens ${formatKz(stats.remaining)} para gastar.`;
  } else if (stats.suggestedDailyLimit < stats.averagePerDay) {
    tip = `Estás a gastar cerca de ${formatKz(stats.averagePerDay)} por dia. Para não passares o orçamento, tenta gastar até ${formatKz(daily)} por dia.`;
  } else {
    tip = `Continua assim. Podes gastar até ${formatKz(daily)} por dia nos próximos ${days} ${days === 1 ? 'dia' : 'dias'}.`;
  }

  return (
    <Card padding="none">
      <ListItem
        icon="calendar-outline"
        title="Dias que faltam"
        trailing={<Text style={styles.value}>{days}</Text>}
        divider
      />
      <ListItem
        icon="stats-chart-outline"
        title="Média gasta por dia"
        trailing={<Money value={stats.averagePerDay} size="body" />}
        divider
      />
      <ListItem
        icon="trending-up-outline"
        title="Podes gastar por dia"
        trailing={<Money value={daily} size="bodyStrong" tone={stats.isOverBudget ? 'danger' : 'success'} />}
        divider
      />
      <View style={styles.tip}>
        <Ionicons name="bulb-outline" size={20} color={theme.colors.primary} />
        <Text style={styles.tipText}>{tip}</Text>
      </View>
    </Card>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    intro: { alignItems: 'center', gap: t.space.xs, paddingTop: t.space.lg, paddingHorizontal: t.space.xs },
    iconCircle: {
      width: 80,
      height: 80,
      borderRadius: 40,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.primarySoft,
      marginBottom: t.space.xs,
    },
    introTitle: { ...t.type.subtitle, color: t.colors.text, textAlign: 'center' },
    introText: { ...t.type.body, color: t.colors.textMuted, textAlign: 'center', maxWidth: 340 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    cardLabel: { ...t.type.footnote, fontWeight: '600', color: t.colors.textMuted },
    percent: { ...t.type.bodyStrong },
    amounts: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap' },
    of: { ...t.type.footnote, color: t.colors.textMuted },
    track: { height: 10, borderRadius: 5, backgroundColor: t.colors.surfaceMuted, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 5 },
    message: { ...t.type.footnote, color: t.colors.textMuted },
    value: { ...t.type.bodyStrong, color: t.colors.text, fontVariant: ['tabular-nums'] },
    tip: {
      flexDirection: 'row',
      gap: t.space.xs,
      padding: t.space.md,
      backgroundColor: t.colors.primarySoft,
    },
    tipText: { ...t.type.footnote, flex: 1, color: t.colors.primary },
  });
