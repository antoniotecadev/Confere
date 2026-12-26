/**
 * A app está a correr dentro do Expo Go (para testes, a partir de um QR code)?
 * O Expo Go não traz alguns módulos nativos da app (voz no telemóvel, ML Kit): aí escondem-se.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';

export const IN_EXPO_GO = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
