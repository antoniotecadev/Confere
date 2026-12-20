/**
 * Na web, o ImagePicker devolve um URL `blob:` que deixa de existir ao recarregar a página.
 * Convertemos a imagem num data URI JPEG reduzido para poder ser guardada no
 * AsyncStorage (localStorage, ~5 MB no total) sem esgotar o espaço disponível.
 */
export async function toPersistableImageUri(uri: string, maxSize = 480): Promise<string> {
  try {
    const img = new window.Image();
    img.src = uri;
    await img.decode();

    const scale = Math.min(1, maxSize / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);

    const ctx = canvas.getContext('2d');
    if (!ctx) return uri;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const dataUri = canvas.toDataURL('image/jpeg', 0.6);
    if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
    return dataUri;
  } catch (error) {
    console.warn('Não foi possível converter a imagem para guardar:', error);
    return uri;
  }
}
