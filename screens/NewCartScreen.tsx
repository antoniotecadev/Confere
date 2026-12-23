import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppHeader, Button, Screen, SectionHeader, TextField } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useThemedStyles } from '@/hooks/use-theme';
import { CartsStorage, type Cart } from '@/utils/carts-storage';
import { requireNewPurchase } from '@/utils/purchase';
import { parsePrice } from '@/utils/price';
import { cartRoute, ROUTES } from '@/utils/routes';
import { supermarkets } from '@/utils/supermarkets';
import { showToast } from '@/utils/toast';

/** Criar carrinho: escolher o supermercado (logótipo ou nome) e, se quiser, quanto quer gastar hoje. */
export default function NewCartScreen() {
  const styles = useThemedStyles(makeStyles);
  const [name, setName] = useState('');
  const [budget, setBudget] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const create = async () => {
    const supermarket = name.trim();
    if (!supermarket) {
      setNameError('Escolhe um supermercado ou escreve o nome.');
      return;
    }
    if (!(await requireNewPurchase())) return;

    const dailyBudget = parsePrice(budget);
    const cart: Cart = {
      id: Date.now().toString(),
      supermarket,
      date: new Date().toISOString(),
      items: [],
      total: 0,
      dailyBudget: dailyBudget > 0 ? dailyBudget : undefined,
    };
    setSaving(true);
    try {
      await CartsStorage.saveCart(cart);
      // replace: o "voltar" do carrinho vai para o Início, não para este formulário
      router.replace(cartRoute(cart.id));
    } catch (error) {
      console.error('Erro ao criar carrinho:', error);
      showToast('Não foi possível criar o carrinho. Tenta de novo.', { tone: 'danger' });
      setSaving(false);
    }
  };

  return (
    <Screen
      header={<AppHeader title="Novo carrinho" back backFallback={ROUTES.home} />}
      footer={<Button title="Criar carrinho" icon="cart" onPress={create} loading={saving} />}
    >
      <SectionHeader title="Em que supermercado estás?" />
      <View style={styles.grid} accessibilityRole="radiogroup">
        {supermarkets.map((market) => {
          const selected = name.trim().toLowerCase() === market.name.toLowerCase();
          return (
            <Pressable
              key={market.id}
              onPress={() => {
                setName(market.name);
                setNameError(null);
              }}
              accessibilityRole="radio"
              accessibilityLabel={market.name}
              accessibilityState={{ checked: selected }}
              style={({ pressed }) => [styles.tile, selected && styles.tileSelected, pressed && styles.tilePressed]}
            >
              <View style={styles.logoBox}>
                <Image source={market.logo} style={styles.logo} contentFit="contain" />
              </View>
              <Text style={[styles.tileName, selected && styles.tileNameSelected]} numberOfLines={1}>
                {market.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <TextField
        label="Supermercado"
        placeholder="Ex.: Shoprite, Kero, Candando"
        value={name}
        onChangeText={(text) => {
          setName(text);
          setNameError(null);
        }}
        error={nameError}
        helper="Se não estiver na lista, escreve o nome."
        autoCapitalize="words"
        returnKeyType="next"
      />
      <TextField
        label="Quanto queres gastar hoje? (opcional)"
        placeholder="Ex.: 10 000"
        variant="money"
        value={budget}
        onChangeText={setBudget}
        helper="Avisamos-te quando estiveres perto deste valor."
        returnKeyType="done"
        onSubmitEditing={create}
      />
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs },
    tile: {
      // 3 por linha em telemóvel; mais em ecrãs largos
      flexBasis: '31%',
      flexGrow: 1,
      maxWidth: 160,
      alignItems: 'center',
      gap: 6,
      padding: t.space.xs,
      borderRadius: t.radius.md,
      borderWidth: 2,
      borderColor: 'transparent',
      backgroundColor: t.colors.surface,
      ...t.shadow.card,
    },
    tileSelected: { borderColor: t.colors.primary, backgroundColor: t.colors.primarySoft },
    tilePressed: { opacity: 0.8 },
    logoBox: {
      width: '100%',
      height: 52,
      borderRadius: t.radius.sm,
      backgroundColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 6,
    },
    logo: { width: '100%', height: '100%' },
    tileName: { ...t.type.caption, color: t.colors.textMuted, textAlign: 'center' },
    tileNameSelected: { color: t.colors.primary, fontWeight: '700' },
  });
