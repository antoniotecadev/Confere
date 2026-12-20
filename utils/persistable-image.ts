/**
 * Android/iOS: o URI devolvido pelo ImagePicker é um ficheiro local que persiste,
 * por isso é guardado tal como está. Ver persistable-image.web.ts para a web.
 */
export async function toPersistableImageUri(uri: string, _maxSize?: number): Promise<string> {
  return uri;
}
