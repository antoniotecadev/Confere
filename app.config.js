/**
 * Configuração da app: o app.json, tal como está.
 *
 * Única excepção: com EXPO_GO_UPDATE=1 o update é publicado com a
 * versão de runtime do Expo Go (exposdk:58.0.0), a única que o Expo Go aceita abrir. Os builds
 * nativos continuam com a política appVersion e nunca recebem esse update.
 *
 * Publicar para o Expo Go (Git Bash):
 *   EXPO_GO_UPDATE=1 npx eas-cli update --channel expo-go --platform all --message "..."
 */
module.exports = ({ config }) => {
  if (process.env.EXPO_GO_UPDATE !== '1') return config;
  const sdkMajor = require('expo/package.json').version.split('.')[0];
  return { ...config, runtimeVersion: `exposdk:${sdkMajor}.0.0` };
};
