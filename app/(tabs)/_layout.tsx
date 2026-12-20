import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/hooks/use-theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

const TABS: { name: string; title: string; icon: IconName; iconActive: IconName }[] = [
  { name: 'index', title: 'Início', icon: 'home-outline', iconActive: 'home' },
  { name: 'lista', title: 'Lista', icon: 'list-outline', iconActive: 'list' },
  { name: 'conferir', title: 'Conferir', icon: 'receipt-outline', iconActive: 'receipt' },
  { name: 'estatisticas', title: 'Estatísticas', icon: 'stats-chart-outline', iconActive: 'stats-chart' },
  { name: 'mais', title: 'Mais', icon: 'ellipsis-horizontal-circle-outline', iconActive: 'ellipsis-horizontal-circle' },
];

/** Barra inferior com os 5 destinos principais, sempre com rótulo (mais claro do que só ícones). */
export default function TabsLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // Altura explícita: ícone + rótulo inteiros, mais a área do indicador home do iPhone
  const bottom = Math.max(insets.bottom, 8);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textSubtle,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
        tabBarStyle: {
          backgroundColor: theme.colors.tabBar,
          borderTopColor: theme.colors.border,
          height: theme.size.tabBar + bottom,
          paddingTop: 6,
          paddingBottom: bottom,
        },
        sceneStyle: { backgroundColor: theme.colors.background },
        // Na web não há gesto de voltar entre separadores: a mudança é instantânea
        animation: Platform.OS === 'web' ? 'none' : 'shift',
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarAccessibilityLabel: tab.title,
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? tab.iconActive : tab.icon} size={24} color={color as string} />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
