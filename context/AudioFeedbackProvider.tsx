import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';

export type FeedbackType = 'positive' | 'negative' | 'beep';
/** Sons do modo inteligente (além dos três de sempre). */
export type SoundName = FeedbackType | 'smartOn' | 'smartOff' | 'remove' | 'notUnderstood' | 'ask';

const SOURCES: Record<SoundName, number> = {
  positive: require('@/assets/sounds/positive.mp3'),
  negative: require('@/assets/sounds/negative.mp3'),
  beep: require('@/assets/sounds/beep.mp3'),
  smartOn: require('@/assets/sounds/smart-on.wav'),
  smartOff: require('@/assets/sounds/smart-off.wav'),
  remove: require('@/assets/sounds/remove.wav'),
  notUnderstood: require('@/assets/sounds/not-understood.wav'),
  ask: require('@/assets/sounds/ask.wav'),
};

const HAPTIC: Partial<Record<SoundName, Haptics.NotificationFeedbackType>> = {
  positive: Haptics.NotificationFeedbackType.Success,
  negative: Haptics.NotificationFeedbackType.Error,
  beep: Haptics.NotificationFeedbackType.Success,
  notUnderstood: Haptics.NotificationFeedbackType.Warning,
};

interface AudioFeedbackContextType {
  playFeedbackSound: (type: FeedbackType) => void;
  playPositiveSound: () => void;
  playNegativeSound: () => void;
  playBeepSound: () => void;
  /** Toca qualquer som (com vibração leve no telemóvel). */
  playSound: (name: SoundName) => void;
  /**
   * Prepara os sons para tocarem mais tarde sem toque (chamar dentro de um toque).
   * No iPhone, um som só pode tocar "sozinho" depois de ter tocado uma vez num gesto.
   */
  unlock: (names: SoundName[]) => void;
  stopAllSounds: () => void;
}

const noop = () => {};
const AudioFeedbackContext = createContext<AudioFeedbackContextType>({
  playFeedbackSound: noop,
  playPositiveSound: noop,
  playNegativeSound: noop,
  playBeepSound: noop,
  playSound: noop,
  unlock: noop,
  stopAllSounds: noop,
});

/** Sons de retorno da app. Os players são criados só quando um som é usado pela primeira vez. */
export function AudioFeedbackProvider({ children }: { children: ReactNode }) {
  const players = useRef(new Map<SoundName, AudioPlayer>());
  const released = useRef(false);

  const getPlayer = useCallback((name: SoundName): AudioPlayer | null => {
    if (released.current) return null;
    let player = players.current.get(name);
    if (!player) {
      try {
        player = createAudioPlayer(SOURCES[name]);
        players.current.set(name, player);
      } catch (error) {
        console.warn('Som indisponível:', name, error);
        return null;
      }
    }
    return player;
  }, []);

  const playSound = useCallback(
    (name: SoundName) => {
      const player = getPlayer(name);
      if (!player) return;
      try {
        player.volume = 1;
        void player.seekTo(0);
        player.play();
        const haptic = HAPTIC[name];
        if (Platform.OS !== 'web') {
          if (haptic !== undefined) void Haptics.notificationAsync(haptic);
          else void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }
      } catch (error) {
        console.warn('Erro ao tocar som:', error);
      }
    },
    [getPlayer]
  );

  const unlock = useCallback(
    (names: SoundName[]) => {
      if (Platform.OS !== 'web') return;
      for (const name of names) {
        const player = getPlayer(name);
        if (!player) continue;
        try {
          player.volume = 0;
          player.play();
          setTimeout(() => {
            try {
              player.pause();
              void player.seekTo(0);
              player.volume = 1;
            } catch {
              // ignorar
            }
          }, 60);
        } catch {
          // ignorar
        }
      }
    },
    [getPlayer]
  );

  const stopAllSounds = useCallback(() => {
    players.current.forEach((player) => {
      try {
        player.pause();
      } catch {
        // ignorar
      }
    });
  }, []);

  useEffect(() => {
    const map = players.current;
    return () => {
      released.current = true;
      map.forEach((player) => {
        try {
          player.release();
        } catch {
          // ignorar
        }
      });
      map.clear();
    };
  }, []);

  const value = useMemo<AudioFeedbackContextType>(
    () => ({
      playSound,
      unlock,
      stopAllSounds,
      playFeedbackSound: (type) => playSound(type),
      playPositiveSound: () => playSound('positive'),
      playNegativeSound: () => playSound('negative'),
      playBeepSound: () => playSound('beep'),
    }),
    [playSound, stopAllSounds, unlock]
  );

  return <AudioFeedbackContext.Provider value={value}>{children}</AudioFeedbackContext.Provider>;
}

/** Sons de retorno: `const { playBeepSound, playSound } = useAudioFeedback();` */
export function useAudioFeedback(): AudioFeedbackContextType {
  return useContext(AudioFeedbackContext);
}
