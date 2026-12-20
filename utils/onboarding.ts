import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * A pessoa já viu a apresentação? O layout raiz usa isto para decidir entre a apresentação e a app
 * (com `Stack.Protected`), sem um ecrã intermédio de splash.
 */
const ONBOARDING_KEY = '@confere:hasSeenOnboarding';

let seen: boolean | null = null;
let loading: Promise<boolean> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function subscribeOnboarding(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** `null` enquanto ainda não foi lido do armazenamento. */
export const getOnboardingSeen = () => seen;

export function loadOnboardingSeen(): Promise<boolean> {
  loading ??= AsyncStorage.getItem(ONBOARDING_KEY)
    .then((value) => value === 'true')
    .catch(() => false)
    .then((value) => {
      seen = value;
      emit();
      return value;
    });
  return loading;
}

export async function completeOnboarding() {
  seen = true;
  emit();
  try {
    await AsyncStorage.setItem(ONBOARDING_KEY, 'true');
  } catch (error) {
    console.error('Erro ao guardar o fim da apresentação:', error);
  }
}
