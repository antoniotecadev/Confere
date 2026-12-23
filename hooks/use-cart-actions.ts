import { File } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import { CartsStorage, type Cart, type CartItem } from '@/utils/carts-storage';
import { chargeOnFirstProduct } from '@/utils/purchase';
import { showToast } from '@/utils/toast';

/** Tempo para "Desfazer" antes de apagar de vez a foto de um produto removido. */
export const UNDO_MS = 6000;

/** `charged`: gastou-se agora 1 compra (o aviso já foi mostrado); `blocked`: sem saldo, não guardou. */
export type PersistResult = 'ok' | 'charged' | 'blocked';

export const totalOf = (items: CartItem[]) => items.reduce((sum, item) => sum + item.price * item.quantity, 0);

let lastId = 0;
/** Id único mesmo quando vários produtos entram no mesmo milissegundo (voz). */
export function newItemId(): string {
  const now = Date.now();
  lastId = now > lastId ? now : lastId + 1;
  return String(lastId);
}

/**
 * Estado e acções de um carrinho, partilhados pelo ecrã do carrinho e pelo modo inteligente.
 * O carrinho actual fica também numa ref: várias acções seguidas (ex.: frases ditas depressa)
 * partem sempre da versão mais recente, e não de uma cópia antiga.
 */
export function useCartActions(cartId: string) {
  // undefined = a carregar; null = não existe
  const [cart, setCartState] = useState<Cart | null | undefined>(undefined);
  const cartRef = useRef<Cart | null | undefined>(undefined);
  const pendingPhotoDeletes = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const setCart = useCallback((next: Cart | null | undefined) => {
    cartRef.current = next;
    setCartState(next);
  }, []);

  const load = useCallback(async () => {
    try {
      setCart(await CartsStorage.getCartById(cartId));
    } catch (error) {
      console.error('Erro ao carregar carrinho:', error);
      setCart(null);
    }
  }, [cartId, setCart]);

  // Recarrega ao voltar do ecrã de adicionar produto
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Ao sair do ecrã, cancela as remoções de fotos pendentes (a foto fica, por segurança)
  useEffect(() => {
    const pending = pendingPhotoDeletes.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  const getItems = useCallback(() => cartRef.current?.items ?? [], []);

  /**
   * Guarda a lista. Ao pôr o 1.º produto num carrinho novo gasta 1 compra (e mostra o aviso):
   * devolve `charged`. Sem saldo não guarda e devolve `blocked` (a folha "Carregar" já aparece).
   */
  const persist = useCallback(
    async (nextItems: CartItem[]): Promise<PersistResult> => {
      const current = cartRef.current;
      if (!current) return 'blocked';
      const charge = await chargeOnFirstProduct(current, { ...current, items: nextItems, total: totalOf(nextItems) });
      if (charge.status === 'blocked') return 'blocked';
      // Outra acção pode ter guardado entretanto: parte da versão mais recente
      const latest = cartRef.current ?? current;
      const next: Cart = { ...latest, items: nextItems, total: totalOf(nextItems) };
      if (charge.status === 'charged') next.chargedAt = charge.cart.chargedAt;
      setCart(next);
      try {
        await CartsStorage.updateCart(next);
      } catch (error) {
        console.error('Erro ao guardar carrinho:', error);
        showToast('Não foi possível guardar a alteração.', { tone: 'danger' });
      }
      return charge.status;
    },
    [setCart],
  );

  /** Apaga a foto de um produto removido daqui a `delay` ms, se ninguém desfizer. */
  const schedulePhotoDelete = useCallback((item: CartItem, delay = UNDO_MS) => {
    if (Platform.OS === 'web' || !item.imageUri) return;
    const uri = item.imageUri;
    const old = pendingPhotoDeletes.current.get(item.id);
    if (old) clearTimeout(old);
    pendingPhotoDeletes.current.set(
      item.id,
      setTimeout(() => {
        pendingPhotoDeletes.current.delete(item.id);
        try {
          const photo = new File(uri);
          if (photo.exists) photo.delete();
        } catch (error) {
          console.warn('Erro ao apagar foto:', error);
        }
      }, delay),
    );
  }, []);

  /** Desfazer: a foto destes produtos já não é apagada. */
  const keepPhotos = useCallback((items: CartItem[]) => {
    for (const item of items) {
      const timer = pendingPhotoDeletes.current.get(item.id);
      if (timer) clearTimeout(timer);
      pendingPhotoDeletes.current.delete(item.id);
    }
  }, []);

  /** Remove um produto e devolve a posição em que estava (para desfazer). */
  const removeItem = useCallback(
    async (item: CartItem, photoDelay = UNDO_MS) => {
      const items = getItems();
      const index = items.findIndex((it) => it.id === item.id);
      await persist(items.filter((it) => it.id !== item.id));
      schedulePhotoDelete(item, photoDelay);
      return index;
    },
    [getItems, persist, schedulePhotoDelete],
  );

  /** Repõe um produto removido na mesma posição. */
  const restoreItem = useCallback(
    async (item: CartItem, index: number) => {
      keepPhotos([item]);
      const restored = getItems().filter((it) => it.id !== item.id);
      restored.splice(Math.max(0, Math.min(index, restored.length)), 0, item);
      await persist(restored);
    },
    [getItems, keepPhotos, persist],
  );

  return { cart, getItems, load, persist, removeItem, restoreItem, schedulePhotoDelete, keepPhotos };
}
