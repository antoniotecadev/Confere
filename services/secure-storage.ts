// Android/iOS: Keychain / Keystore via expo-secure-store.
// A versão web está em secure-storage.web.ts (o Metro escolhe pela extensão).
export { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';
