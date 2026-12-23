/**
 * Área de administração — carregada só quando se navega para /admin/*.
 *
 * Protege todas as rotas filhas (redireciona para /admin/login sem sessão) e partilha a sessão
 * num contexto. Cada ecrã desenha o seu próprio cabeçalho (AppHeader).
 */

import { AdminAuthService } from '@/services/AdminAuthService';
import * as Clipboard from 'expo-clipboard';
import { router, Stack, usePathname } from 'expo-router';
import { User } from 'firebase/auth';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { showToast } from '@/utils/toast';

// ─── Contexto Admin ───────────────────────────────────────────────────────────
interface AdminContextValue {
  adminUser: User | null;
  setAdminUser: (u: User | null) => void;
  logout: () => Promise<void>;
}

const AdminContext = createContext<AdminContextValue>({
  adminUser: null,
  setAdminUser: () => {},
  logout: async () => {},
});

export const useAdmin = () => useContext(AdminContext);

/** Largura máxima do conteúdo: o admin é usado sobretudo em computador/tablet. */
export const ADMIN_MAX_WIDTH = 960;

/** Copia um valor (ID, número) e confirma com um toast, sem obrigar a tocar em "OK". */
export async function copyWithToast(text: string, label: string) {
  try {
    await Clipboard.setStringAsync(text);
    showToast(`${label} copiado`, { tone: 'success' });
  } catch (error) {
    console.error('Erro ao copiar:', error);
    showToast(`Não foi possível copiar: ${label.toLowerCase()}`, { tone: 'danger' });
  }
}

// ─── Layout ───────────────────────────────────────────────────────────────────
export default function AdminLayout() {
  const t = useTheme();
  const pathname = usePathname();
  const [adminUser, setAdminUser] = useState<User | null>(null);
  // Ao recarregar ou abrir um link directo, o Firebase demora um instante a recuperar a sessão
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let cancelled = false;
    AdminAuthService.restoreSession().then((user) => {
      if (cancelled) return;
      setAdminUser(user);
      setChecking(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const onLogin = pathname === '/admin/login';
  // Sem sessão de admin: só o ecrã de entrada
  useEffect(() => {
    if (!checking && !adminUser && !onLogin) router.replace('/admin/login');
  }, [adminUser, checking, onLogin]);

  const logout = async () => {
    if (adminUser) {
      await AdminAuthService.logout(adminUser.email ?? '', adminUser.uid);
    }
    setAdminUser(null);
    router.replace('/admin/login');
  };

  if ((checking || !adminUser) && !onLogin) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.background }}>
        <ActivityIndicator color={t.colors.primary} accessibilityLabel="A confirmar a sessão" />
      </View>
    );
  }

  return (
    <AdminContext.Provider value={{ adminUser, setAdminUser, logout }}>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: t.colors.background },
        }}
      >
        <Stack.Screen name="login"    options={{ title: 'Admin — Acesso' }} />
        <Stack.Screen name="index"    options={{ title: 'Painel Admin' }} />
        <Stack.Screen name="clients"  options={{ title: 'Clientes' }} />
        <Stack.Screen name="users"    options={{ title: 'Ficha do cliente' }} />
        <Stack.Screen name="payments" options={{ title: 'Pagamentos' }} />
        <Stack.Screen name="messages" options={{ title: 'Mensagens' }} />
        <Stack.Screen name="audit"    options={{ title: 'Auditoria' }} />
      </Stack>
    </AdminContext.Provider>
  );
}
