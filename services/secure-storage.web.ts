// O expo-secure-store não tem implementação web (o módulo é vazio).
// Os browsers não oferecem armazenamento equivalente ao Keychain/Keystore, por isso
// usamos o localStorage: os dados persistem, mas NÃO ficam cifrados.

const PREFIX = 'confere:secure:';

function storage(): Storage | null {
  // Durante a renderização estática (Node) não existe window
  return typeof window !== 'undefined' ? window.localStorage : null;
}

export async function getItemAsync(key: string): Promise<string | null> {
  return storage()?.getItem(PREFIX + key) ?? null;
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  storage()?.setItem(PREFIX + key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  storage()?.removeItem(PREFIX + key);
}
