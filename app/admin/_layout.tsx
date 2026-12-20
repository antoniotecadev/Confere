/**
 * Área de administração — carregada só quando se navega para /admin/*.
 *
 * Protege todas as rotas filhas (redireciona para /admin/login sem sessão) e partilha a sessão
 * num contexto. Cada ecrã desenha o seu próprio cabeçalho (AppHeader).
 */

import { AdminAuthService } from '@/services/AdminAuthService';
import * as Clipboard from 'expo-clipboard';
import { router, Stack, useFocusEffect } from 'expo-router';
import { User } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useState } from 'react';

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
  const [adminUser, setAdminUser] = useState<User | null>(
    AdminAuthService.getCurrentUser()
  );

  // Verificar auth sempre que o layout ganhar foco
  useFocusEffect(
    useCallback(() => {
      const user = AdminAuthService.getCurrentUser();
      if (!user) {
        router.replace('/admin/login');
      } else {
        setAdminUser(user);
      }
    }, [])
  );

  const logout = async () => {
    if (adminUser) {
      await AdminAuthService.logout(adminUser.email ?? '', adminUser.uid);
    }
    setAdminUser(null);
    router.replace('/admin/login');
  };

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
        <Stack.Screen name="users"    options={{ title: 'Utilizadores' }} />
        <Stack.Screen name="payments" options={{ title: 'Pagamentos' }} />
        <Stack.Screen name="messages" options={{ title: 'Mensagens' }} />
        <Stack.Screen name="audit"    options={{ title: 'Auditoria' }} />
      </Stack>
    </AdminContext.Provider>
  );
}
