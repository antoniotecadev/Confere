/**
 * Entrada no painel de administração.
 *
 * - Email + palavra-passe via Firebase Auth (sem "Criar conta", por segurança)
 * - Bloqueio com contagem regressiva visível e aviso de tentativas restantes
 */

import { AdminAuthService, LockoutInfo } from '@/services/AdminAuthService';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppHeader, Button, Card, IconButton, Screen, TextField } from '@/components/ui';
import type { Theme } from '@/constants/theme';
import { useTheme, useThemedStyles } from '@/hooks/use-theme';
import { ROUTES } from '@/utils/routes';
import { showToast } from '@/utils/toast';
import { useAdmin } from './_layout';

const plural = (n: number, word: string) => `${n} ${word}${n !== 1 ? 's' : ''}`;

export default function AdminLoginScreen() {
  const t = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { adminUser, setAdminUser } = useAdmin();

  // Já há sessão de admin (ex.: recarregou a página): vai directo ao painel
  useEffect(() => {
    if (adminUser) router.replace('/admin');
  }, [adminUser]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [lockout, setLockout] = useState<LockoutInfo | null>(null);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Temporizador de contagem regressiva
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const startCountdown = () => {
    if (timerRef.current) clearInterval(timerRef.current);

    timerRef.current = setInterval(async () => {
      const info = await AdminAuthService.getLockoutInfo();
      setLockout(info);
      if (!info.isLocked && timerRef.current) {
        clearInterval(timerRef.current);
      }
    }, 1000);
  };

  useEffect(() => {
    const checkLockout = async () => {
      const info = await AdminAuthService.getLockoutInfo();
      setLockout(info);
      if (info.isLocked) startCountdown();
    };
    checkLockout();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const handleLogin = async () => {
    const missingEmail = !email.trim();
    const missingPassword = !password;
    setEmailError(missingEmail ? 'Escreve o teu email.' : null);
    setPasswordError(missingPassword ? 'Escreve a palavra-passe.' : null);
    if (missingEmail || missingPassword) return;

    setIsLoading(true);

    const result = await AdminAuthService.login(email, password);
    setIsLoading(false);

    if (result.success && result.user) {
      setAdminUser(result.user);
      return;
    }

    if (result.error === 'not_admin') {
      showToast('Esta conta não tem acesso ao painel. Fala com o responsável do Confere.', { tone: 'danger' });
      return;
    }

    // Recarregar estado de bloqueio
    const info = await AdminAuthService.getLockoutInfo();
    setLockout(info);

    if (result.error === 'locked_out' || info.isLocked) {
      startCountdown();
      return; // O ecrã de bloqueio já explica o que se passa
    }

    if (result.error === 'invalid_credentials') {
      const remaining = info.maxAttempts - info.failedAttempts;
      setPasswordError(
        remaining > 0
          ? `Email ou palavra-passe incorrectos. ${remaining === 1 ? 'Resta' : 'Restam'} ${plural(remaining, 'tentativa')} antes do bloqueio.`
          : 'Email ou palavra-passe incorrectos.'
      );
      return;
    }

    if (result.error === 'network_error') {
      showToast('Sem ligação ao servidor. Confirma se tens internet (dados móveis ou Wi-Fi).', { tone: 'danger' });
      return;
    }

    showToast('Ocorreu um erro inesperado. Tenta novamente.', { tone: 'danger' });
  };

  const header = <AppHeader title="Administração" back backFallback={ROUTES.premium} />;

  // ── Estado de bloqueio ──────────────────────────────────────────────────────
  if (lockout?.isLocked) {
    return (
      <Screen header={header} contentStyle={styles.content}>
        <View style={styles.hero}>
          <View style={[styles.heroIcon, styles.heroIconDanger]}>
            <Ionicons name="lock-closed" size={44} color={t.colors.danger} />
          </View>
          <Text style={styles.title} accessibilityRole="header">
            Acesso bloqueado
          </Text>
          <Text style={styles.subtitle}>Demasiadas tentativas falhadas. Tenta novamente em:</Text>
        </View>
        <Card style={styles.countdownCard}>
          <Text style={styles.countdownText} accessibilityLiveRegion="polite">
            {lockout.remainingLabel}
          </Text>
        </Card>
        <Text style={styles.note}>Cada novo bloqueio aumenta o tempo de espera.</Text>
      </Screen>
    );
  }

  const attemptsLeft = lockout ? lockout.maxAttempts - lockout.failedAttempts : 0;

  // ── Formulário ──────────────────────────────────────────────────────────────
  return (
    <Screen header={header} contentStyle={styles.content}>
      <View style={styles.hero}>
        <View style={styles.heroIcon}>
          <Ionicons name="shield-checkmark" size={44} color={t.colors.primary} />
        </View>
        <Text style={styles.title} accessibilityRole="header">
          Painel administrativo
        </Text>
        <Text style={styles.subtitle}>Confere Angola — acesso restrito</Text>
      </View>

      {lockout && lockout.failedAttempts > 0 && (
        <View style={styles.warning} accessibilityLiveRegion="polite">
          <Ionicons name="warning-outline" size={20} color={t.colors.warning} />
          <Text style={styles.warningText}>
            {plural(lockout.failedAttempts, 'tentativa')} {lockout.failedAttempts !== 1 ? 'falhadas' : 'falhada'}.{' '}
            {attemptsLeft === 1 ? 'Resta' : 'Restam'} {attemptsLeft} antes do bloqueio.
          </Text>
        </View>
      )}

      <Card padding="lg">
        <TextField
          label="Email"
          icon="mail-outline"
          placeholder="admin@confere.ao"
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setEmailError(null);
          }}
          error={emailError}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          editable={!isLoading}
          returnKeyType="next"
        />
        <TextField
          label="Palavra-passe"
          icon="lock-closed-outline"
          placeholder="••••••••"
          value={password}
          onChangeText={(value) => {
            setPassword(value);
            setPasswordError(null);
          }}
          error={passwordError}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="current-password"
          editable={!isLoading}
          returnKeyType="go"
          onSubmitEditing={handleLogin}
          accessory={
            <IconButton
              icon={showPassword ? 'eye-off-outline' : 'eye-outline'}
              label={showPassword ? 'Esconder palavra-passe' : 'Mostrar palavra-passe'}
              onPress={() => setShowPassword((v) => !v)}
              color={t.colors.textMuted}
              size={22}
            />
          }
        />
        <Button title="Entrar" icon="log-in-outline" onPress={handleLogin} loading={isLoading} style={styles.submit} />
        <View style={styles.securityNote}>
          <Ionicons name="information-circle-outline" size={18} color={t.colors.textSubtle} />
          <Text style={styles.note}>Todas as sessões ficam registadas para auditoria.</Text>
        </View>
      </Card>
    </Screen>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    // Formulário estreito e centrado também em ecrãs largos
    content: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingTop: t.space.lg },
    hero: { alignItems: 'center', gap: t.space.xs, marginBottom: t.space.xs },
    heroIcon: {
      width: 88,
      height: 88,
      borderRadius: 44,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: t.colors.primarySoft,
      marginBottom: t.space.xs,
    },
    heroIconDanger: { backgroundColor: t.colors.dangerSoft },
    title: { ...t.type.title, color: t.colors.text, textAlign: 'center' },
    subtitle: { ...t.type.body, color: t.colors.textMuted, textAlign: 'center' },
    warning: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: t.space.xs,
      padding: t.space.sm,
      borderRadius: t.radius.md,
      backgroundColor: t.colors.warningSoft,
    },
    warningText: { ...t.type.footnote, color: t.colors.text, flex: 1 },
    submit: { marginTop: t.space.xs },
    securityNote: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space.xs,
      paddingTop: t.space.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.colors.divider,
    },
    note: { ...t.type.caption, color: t.colors.textSubtle, flexShrink: 1, textAlign: 'center' },
    countdownCard: { alignItems: 'center', backgroundColor: t.colors.dangerSoft, borderWidth: 0, boxShadow: 'none' },
    countdownText: { ...t.type.money, color: t.colors.danger, letterSpacing: 2 },
  });
