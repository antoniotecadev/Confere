import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { CartProvider } from '@/app/store/CartContext';
import { AudioFeedbackProvider } from '@/context/AudioFeedbackProvider';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { initNotifications } from '@/services/NotificationService';

export default function RootLayout() {
  const colorScheme = useColorScheme();

  useEffect(() => {
    initNotifications();
  }, []);

  return (
    <AudioFeedbackProvider>
      <CartProvider>
        <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="screens/SplashScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/OnboardingScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/HomeScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/CartScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/AddProductScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/ComparisonScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/StatisticsScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/HistoryScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/SettingsScreen" options={{ headerShown: false }} />
            <Stack.Screen name="screens/PriceComparisonScreen" options={{ headerShown: false }} />
            {/* Admin — carregado lazily, só quando navegado */}
            <Stack.Screen name="admin" options={{ headerShown: false }} />
          </Stack>
          <StatusBar style="auto" />
        </ThemeProvider>
      </CartProvider>
    </AudioFeedbackProvider>
  );
}
