import * as Clipboard from 'expo-clipboard';
import { useCallback } from 'react';

import { showToast } from '@/utils/toast';

const useUtils = () => {
  const copyToClipboard = useCallback(async (text: string, label: string) => {
    try {
      await Clipboard.setStringAsync(text);
      showToast(`${label} copiado`, { tone: 'success' });
      return { success: true };
    } catch (error) {
      console.error('Erro ao copiar:', error);
      showToast(`Não foi possível copiar ${label}. Tenta outra vez.`, { tone: 'danger' });
    }
  }, []);

  return { copyToClipboard };
};

export default useUtils;
