import { Redirect } from 'expo-router';

/** Endereços antigos (/screens/HomeScreen, ...) de versões anteriores da app: vão para o Início. */
export default function LegacyScreensRedirect() {
  return <Redirect href="/" />;
}
