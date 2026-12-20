import Constants from 'expo-constants';
import { router, type Href } from 'expo-router';
import { StyleSheet, Text } from 'react-native';

import { AccessBanner } from '@/components/AccessBanner';
import { AppHeader, Card, ListItem, Screen, SectionHeader } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useAccess } from '@/hooks/use-access';
import { useThemedStyles } from '@/hooks/use-theme';
import { ROUTES } from '@/utils/routes';

type Item = { icon: Parameters<typeof ListItem>[0]['icon']; title: string; subtitle: string; href: string };

const TOOLS: Item[] = [
  { icon: 'wallet-outline', title: 'Orçamento do mês', subtitle: 'Define quanto queres gastar', href: ROUTES.budget },
  { icon: 'heart-outline', title: 'Favoritos', subtitle: 'Produtos que compras sempre', href: ROUTES.favorites },
  { icon: 'pricetags-outline', title: 'Preços nos supermercados', subtitle: 'Compara o mesmo produto em várias lojas', href: ROUTES.prices },
  { icon: 'calculator-outline', title: 'Calculadora de desconto', subtitle: 'Quanto pagas com a promoção', href: ROUTES.calculator },
];

export default function MoreScreen() {
  const styles = useThemedStyles(makeStyles);
  const access = useAccess();
  const go = (href: string) => router.push(href as Href);

  const account: Item[] = [
    {
      icon: 'star-outline',
      title: 'Premium',
      subtitle: access?.state === 'premium' ? 'Ativo' : 'Ver planos e pagamento',
      href: ROUTES.premium,
    },
    { icon: 'settings-outline', title: 'Definições', subtitle: 'Cópia de segurança, dados e som', href: ROUTES.settings },
    { icon: 'chatbubble-ellipses-outline', title: 'Ajuda e contacto', subtitle: 'Fala connosco', href: ROUTES.contact },
  ];

  const renderGroup = (items: Item[]) => (
    <Card padding="none">
      {items.map((item, index) => (
        <ListItem
          key={item.href}
          icon={item.icon}
          title={item.title}
          subtitle={item.subtitle}
          divider={index < items.length - 1}
          onPress={() => go(item.href)}
        />
      ))}
    </Card>
  );

  return (
    <Screen insideTabs header={<AppHeader title="Mais" />}>
      <AccessBanner />
      <SectionHeader title="Ferramentas" />
      {renderGroup(TOOLS)}
      <SectionHeader title="Conta e ajuda" />
      {renderGroup(account)}
      <Text style={styles.version}>Confere {Constants.expoConfig?.version ?? ''}</Text>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    version: { ...t.type.caption, color: t.colors.textSubtle, textAlign: 'center', marginTop: t.space.xs },
  });
