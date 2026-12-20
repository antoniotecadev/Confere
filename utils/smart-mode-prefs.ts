import AsyncStorage from '@react-native-async-storage/async-storage';

/** Preferências do modo inteligente, guardadas no telemóvel. */
export interface SmartModePrefs {
  /** Mostrar as dicas de frases no ecrã. */
  showHints: boolean;
  /** A apresentação da 1.ª vez já foi vista. */
  introSeen: boolean;
}

const KEY = '@confere:smartMode';
export const DEFAULT_SMART_PREFS: SmartModePrefs = {
  showHints: true,
  introSeen: false,
};

export async function loadSmartPrefs(): Promise<SmartModePrefs> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? { ...DEFAULT_SMART_PREFS, ...JSON.parse(raw) } : DEFAULT_SMART_PREFS;
  } catch {
    return DEFAULT_SMART_PREFS;
  }
}

export async function saveSmartPrefs(prefs: SmartModePrefs): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // Sem armazenamento: as preferências valem só nesta sessão
  }
}
