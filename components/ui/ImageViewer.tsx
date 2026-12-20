import { Image } from 'expo-image';
import { Modal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from './IconButton';

/** Mostra uma foto em ecrã inteiro, com fundo escuro e botão "Fechar foto". */
export function ImageViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={!!uri} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.viewer}>
        {uri ? <Image source={{ uri }} style={styles.image} contentFit="contain" /> : null}
        <IconButton
          icon="close"
          label="Fechar foto"
          color="#FFFFFF"
          onPress={onClose}
          style={[styles.close, { top: insets.top + 8 }]}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.94)', alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '85%' },
  close: { position: 'absolute', right: 16, backgroundColor: 'rgba(255, 255, 255, 0.16)', borderRadius: 22 },
});
