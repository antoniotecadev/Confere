import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type { Ref } from 'react';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { Modal, Platform, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAudioFeedback } from '@/context/AudioFeedbackProvider';
import { newItemId, totalOf, type useCartActions } from '@/hooks/use-cart-actions';
import { useVoiceTurn, type TurnMode } from '@/hooks/use-voice-turn';
import { speechOut, spokenKz } from '@/services/speech-out';
import type { CartItem } from '@/utils/carts-storage';
import { formatKz } from '@/utils/price';
import { DEFAULT_SMART_PREFS, loadSmartPrefs, saveSmartPrefs, type SmartModePrefs } from '@/utils/smart-mode-prefs';
import { findBestMatch } from '@/utils/text-match';
import { interpret, onlyNumber, type Command } from '@/utils/voice-commands';

import { AgentOrb, type OrbMood } from './AgentOrb';
import { SMART } from './palette';
import { SmartItemList } from './SmartItemList';
import { SmartCaption, SmartDraft, SmartHints, SmartMenu, TopButton, type ReplyTone } from './SmartParts';

export interface SmartModeHandle {
  /** Abrir o modo (chamar dentro do toque: no iPhone o microfone, o som e a voz só arrancam com um gesto). */
  open: () => void;
}

interface SmartModeProps {
  ref?: Ref<SmartModeHandle>;
  actions: ReturnType<typeof useCartActions>;
  /** Orçamento de hoje, se houver: o agente avisa aos 80% e ao passar. */
  budget?: number;
  /** "Terminar e conferir". */
  onCheck: () => void;
}

interface Draft {
  name: string;
  quantity: number;
}

/** Pausa entre a resposta e a próxima escuta (o som acabar). */
const RELISTEN_DELAY_MS = 350;
const KEEP_AWAKE_TAG = 'smart-mode';
/** Fotos de produtos tirados por voz: há mais tempo para "desfaz". */
const PHOTO_DELETE_MS = 120_000;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;


/**
 * Modo inteligente: um "agente" de ecrã inteiro que regista os produtos por voz.
 * Sem IA nem servidor: reconhecimento de voz do sistema + intérprete de frases em português.
 */
export function SmartMode({ ref, actions, budget, onCheck }: SmartModeProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { playSound, unlock } = useAudioFeedback();

  const [visible, setVisible] = useState(false);
  const [prefs, setPrefs] = useState<SmartModePrefs>(DEFAULT_SMART_PREFS);
  const prefsRef = useRef(prefs);

  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState<{ text: string; tone: ReplyTone; undoable: boolean }>({
    text: '',
    tone: 'info',
    undoable: false,
  });
  const [draft, setDraftState] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const [transientMood, setTransientMood] = useState<OrbMood | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [forceHints, setForceHints] = useState(false);

  const undoStack = useRef<CartItem[][]>([]);
  const lastItemId = useRef<string | null>(null);
  const askWhich = useRef<{ candidates: CartItem[]; quantity?: number } | null>(null);
  const unknownCount = useRef(0);
  const budgetWarned = useRef({ near: false, over: false });
  const moodTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const items = actions.cart?.items ?? [];
  const total = totalOf(items);
  const speaking = useSyncExternalStore(
    speechOut.subscribe,
    () => speechOut.speaking,
    () => false,
  );

  /** O modo está aberto (para continuações assíncronas). */
  const visibleRef = useRef(false);
  const menuOpenRef = useRef(false);
  /** Não voltar a ouvir sozinho (o sistema pediu um toque, ou a pessoa disse "pausa"). */
  const autoBlocked = useRef(false);
  /** Vezes seguidas sem ouvir nada: à 2.ª, parar e esperar um toque. */
  const emptyTurns = useRef(0);
  /** O sistema recusou ouvir sem toque: nesta sessão, cada frase começa com um toque. */
  const autoRefused = useRef(false);
  /** Fim da última resposta falada (só se volta a ouvir depois). */
  const speechDone = useRef<Promise<void>>(Promise.resolve());

  const phraseRef = useRef<(text: string, mode: TurnMode, auto: boolean) => void>(() => {});
  const refusedRef = useRef<() => void>(() => {});
  const turn = useVoiceTurn({
    onPhrase: (text, mode, auto) => phraseRef.current(text, mode, auto),
    onRefused: () => refusedRef.current(),
  });

  // ── Preferências ───────────────────────────────────────────────────────
  useEffect(() => {
    void loadSmartPrefs().then((loaded) => {
      prefsRef.current = loaded;
      setPrefs(loaded);
      speechOut.setEnabled(loaded.voiceReplies);
    });
  }, []);

  const updatePrefs = useCallback((patch: Partial<SmartModePrefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    setPrefs(next);
    void saveSmartPrefs(next);
    if (patch.voiceReplies !== undefined) speechOut.setEnabled(patch.voiceReplies);
  }, []);

  // Ecrã sempre ligado enquanto o modo está aberto
  useEffect(() => {
    if (!visible) return;
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [visible]);

  useEffect(
    () => () => {
      if (moodTimer.current) clearTimeout(moodTimer.current);
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    [],
  );

  // ── Retorno: legenda, voz, agente ──────────────────────────────────────
  const setMenu = (open: boolean) => {
    menuOpenRef.current = open;
    if (open) turn.cancel();
    setMenuOpen(open);
  };

  const setDraft = (next: Draft | null) => {
    draftRef.current = next;
    setDraftState(next);
  };

  /** Mostra a resposta e (se ligado) di-la. `speech: null` = só escrita. */
  const respond = (text: string, tone: ReplyTone = 'info', speech: string | null = text, undoable = false) => {
    setReply({ text, tone, undoable });
    // O microfone está sempre desligado aqui: a voz da app nunca é ouvida como ordem
    speechDone.current = speech && prefsRef.current.voiceReplies ? speechOut.say(speech) : Promise.resolve();
  };

  const flash = (mood: OrbMood) => {
    if (moodTimer.current) clearTimeout(moodTimer.current);
    setTransientMood(mood);
    moodTimer.current = setTimeout(() => setTransientMood(null), 900);
  };

  const highlight = (id: string) => {
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    setHighlightId(id);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 1600);
  };

  const pushUndo = () => {
    undoStack.current.push(actions.getItems().map((item) => ({ ...item })));
    if (undoStack.current.length > 30) undoStack.current.shift();
  };

  /** Aviso do orçamento, uma vez aos 80% e outra ao passar. */
  const budgetNote = (): string => {
    if (!budget) return '';
    const spent = totalOf(actions.getItems());
    if (spent > budget && !budgetWarned.current.over) {
      budgetWarned.current = { near: true, over: true };
      return ' Atenção: passaste o orçamento de hoje.';
    }
    if (spent >= budget * 0.8 && !budgetWarned.current.near) {
      budgetWarned.current.near = true;
      return ' Já usaste 80% do orçamento.';
    }
    return '';
  };

  const lastItem = (): CartItem | null => {
    const list = actions.getItems();
    return list.find((item) => item.id === lastItemId.current) ?? list[list.length - 1] ?? null;
  };

  const findItem = (query: string) => findBestMatch(actions.getItems(), query, (item) => item.name);

  const afterChange = (item: CartItem, text: string, speech: string) => {
    lastItemId.current = item.id;
    highlight(item.id);
    playSound('beep');
    flash('success');
    const note = budgetNote();
    respond(text + note, note ? 'warning' : 'success', speech + note, true);
  };

  // ── Acções ─────────────────────────────────────────────────────────────
  const addItem = async (name: string, price: number | null, quantity: number) => {
    const list = actions.getItems();
    const same = findBestMatch(list, name, (item) => item.name, 0.95).best;
    pushUndo();

    // Repetido: soma à quantidade (ou completa o preço que faltava)
    if (same && (price === null || price === same.price)) {
      const updated = { ...same, quantity: same.quantity + quantity };
      await actions.persist(list.map((item) => (item.id === same.id ? updated : item)));
      afterChange(updated, `${same.name}: agora são ${updated.quantity}`, `${same.name}, agora são ${updated.quantity}.`);
      return;
    }
    if (same && same.price === 0 && price) {
      const updated = { ...same, price, quantity: quantity > 1 ? quantity : same.quantity };
      await actions.persist(list.map((item) => (item.id === same.id ? updated : item)));
      afterChange(updated, `${same.name} — ${formatKz(price)}`, `${same.name}, ${spokenKz(price)}.`);
      return;
    }

    const item: CartItem = { id: newItemId(), name, price: price ?? 0, quantity };
    await actions.persist([...list, item]);
    const label = quantity > 1 ? `${quantity} × ${name}` : name;
    if (price) {
      afterChange(
        item,
        `${label} — ${formatKz(price)}${quantity > 1 ? ' cada' : ''}`,
        `${quantity > 1 ? `${quantity} ${name}` : name}, ${spokenKz(price)}${quantity > 1 ? ' cada' : ''}.`,
      );
    } else {
      afterChange(item, `${label} — sem preço`, `${name}, sem preço.`);
    }
  };

  /** Produto só com nome: entra sem preço (a pessoa pode dizer o preço depois). */
  const commitDraft = async () => {
    const current = draftRef.current;
    if (!current) return;
    setDraft(null);
    await addItem(current.name, null, current.quantity);
  };

  const removeOne = async (item: CartItem, quantity?: number) => {
    pushUndo();
    if (quantity && item.quantity > quantity) {
      const updated = { ...item, quantity: item.quantity - quantity };
      await actions.persist(actions.getItems().map((it) => (it.id === item.id ? updated : it)));
      highlight(item.id);
      playSound('remove');
      respond(`${item.name}: agora são ${updated.quantity}`, 'info', `${item.name}, agora são ${updated.quantity}.`, true);
      return;
    }
    await actions.removeItem(item, PHOTO_DELETE_MS);
    if (lastItemId.current === item.id) lastItemId.current = null;
    playSound('remove');
    respond(`Tirei da lista: ${item.name}`, 'info', `Tirei ${item.name}.`, true);
  };

  const undo = async () => {
    if (draftRef.current) {
      setDraft(null);
      playSound('remove');
      respond('Cancelado.', 'info');
      return;
    }
    const previous = undoStack.current.pop();
    if (!previous) {
      respond('Não há nada para desfazer.', 'warning');
      return;
    }
    actions.keepPhotos(previous);
    await actions.persist(previous);
    playSound('remove');
    respond('Desfeito.', 'info');
  };

  const notUnderstood = (text: string) => {
    unknownCount.current += 1;
    if (unknownCount.current >= 2) setForceHints(true);
    playSound('notUnderstood');
    flash('error');
    respond(
      text.length > 40 ? 'Não percebi. Experimenta: «Arroz 2500».' : `Não percebi «${text}». Experimenta: «Arroz 2500».`,
      'error',
      'Não percebi.',
    );
  };

  const close = async (thenCheck: boolean) => {
    if (draftRef.current) await commitDraft();
    turn.cancel();
    visibleRef.current = false;
    setVisible(false);
    setMenu(false);
    setEditing(false);
    playSound('smartOff');
    const list = actions.getItems();
    if (list.length && prefsRef.current.voiceReplies) {
      void speechOut.say(
        thenCheck
          ? 'Vamos conferir.'
          : `Até já! Tens ${plural(list.length, 'produto', 'produtos')}, ${spokenKz(totalOf(list))}.`,
      );
    } else {
      void speechOut.stop();
    }
    if (thenCheck) onCheck();
  };

  const run = async (command: Command, raw: string) => {
    // Qualquer ordem que não complete o rascunho fecha-o (sem preço), excepto "desfaz" e quantidade
    if (draftRef.current && !['price', 'quantity', 'undo', 'ignore', 'add'].includes(command.type)) {
      await commitDraft();
    }

    switch (command.type) {
      case 'ignore':
        return;

      case 'add': {
        unknownCount.current = 0;
        if (draftRef.current) await commitDraft();
        if (command.price === null) {
          // Só o nome: perguntar o preço
          setDraft({ name: command.name, quantity: command.quantity });
          playSound('ask');
          respond(`${command.name}: qual é o preço?`, 'info', `${command.name}. Qual é o preço?`);
          return;
        }
        await addItem(command.name, command.price, command.quantity);
        return;
      }

      case 'price': {
        unknownCount.current = 0;
        const pending = draftRef.current;
        if (pending) {
          setDraft(null);
          await addItem(pending.name, command.price, pending.quantity);
          return;
        }
        const target = command.target ? findItem(command.target).best : lastItem();
        if (!target) {
          notUnderstood(raw);
          return;
        }
        pushUndo();
        const updated = { ...target, price: command.price };
        await actions.persist(actions.getItems().map((item) => (item.id === target.id ? updated : item)));
        afterChange(updated, `${target.name} — ${formatKz(command.price)}`, `${target.name}, ${spokenKz(command.price)}.`);
        return;
      }

      case 'quantity': {
        const pending = draftRef.current;
        if (pending && !command.target) {
          const quantity = command.mode === 'set' ? command.value : pending.quantity + command.value;
          setDraft({ ...pending, quantity: Math.max(1, quantity) });
          respond(`${quantity} × ${pending.name}: qual é o preço?`, 'info', null);
          return;
        }
        const target = command.target ? findItem(command.target).best : lastItem();
        if (!target) {
          notUnderstood(raw);
          return;
        }
        pushUndo();
        const quantity = Math.max(1, command.mode === 'set' ? command.value : target.quantity + command.value);
        const updated = { ...target, quantity };
        await actions.persist(actions.getItems().map((item) => (item.id === target.id ? updated : item)));
        afterChange(updated, `${target.name}: ${plural(quantity, 'unidade', 'unidades')}`, `${target.name}, ${quantity}.`);
        return;
      }

      case 'remove': {
        const list = actions.getItems();
        const { target } = command;
        if (!list.length) {
          respond('A lista está vazia.', 'warning');
          return;
        }
        if (target.kind === 'last') {
          const item = lastItem();
          if (item) await removeOne(item, command.quantity);
          return;
        }
        if (target.kind === 'index') {
          const item = list[target.index - 1];
          if (item) await removeOne(item, command.quantity);
          else respond(`Não há o número ${target.index}. A lista vai até ao ${list.length}.`, 'warning');
          return;
        }
        const match = findItem(target.query);
        if (match.best) {
          await removeOne(match.best, command.quantity);
        } else if (match.ambiguous.length) {
          const candidates = match.ambiguous.slice(0, 3);
          askWhich.current = { candidates, quantity: command.quantity };
          playSound('ask');
          respond(
            `Qual? ${candidates.map((item, i) => `${i + 1}: ${item.name}`).join(' · ')}`,
            'info',
            `Qual? ${candidates.map((item) => item.name).join(', ou ')}?`,
          );
        } else {
          flash('error');
          playSound('notUnderstood');
          respond(`Não encontrei «${target.query}» na lista.`, 'warning', 'Não encontrei esse produto.');
        }
        return;
      }

      case 'undo':
        await undo();
        return;

      case 'total': {
        const list = actions.getItems();
        const spent = totalOf(list);
        const left = budget ? budget - spent : null;
        const extra =
          left === null ? '' : left >= 0 ? ` Ainda podes gastar ${spokenKz(left)}.` : ` Passaste o orçamento em ${spokenKz(-left)}.`;
        respond(
          `Total: ${formatKz(spent)} · ${plural(list.length, 'produto', 'produtos')}`,
          'info',
          `Estás em ${spokenKz(spent)}.${extra}`,
        );
        return;
      }

      case 'count': {
        const list = actions.getItems();
        const units = list.reduce((sum, item) => sum + item.quantity, 0);
        const text =
          units === list.length
            ? `Tens ${plural(list.length, 'produto', 'produtos')}.`
            : `Tens ${plural(list.length, 'produto', 'produtos')}, ${plural(units, 'unidade', 'unidades')}.`;
        respond(text, 'info');
        return;
      }

      case 'summary': {
        const list = actions.getItems();
        if (!list.length) {
          respond('A lista ainda está vazia.', 'info');
          return;
        }
        const spoken = list
          .slice(0, 10)
          .map((item) => `${item.quantity > 1 ? `${item.quantity} ` : ''}${item.name}${item.price ? `, ${spokenKz(item.price * item.quantity)}` : ''}`)
          .join('. ');
        respond(
          `${plural(list.length, 'produto', 'produtos')} · ${formatKz(totalOf(list))}`,
          'info',
          `${spoken}${list.length > 10 ? '. E mais.' : '.'} Total: ${spokenKz(totalOf(list))}.`,
        );
        return;
      }

      case 'pause':
        autoBlocked.current = true;
        respond('Em pausa. Toca no agente para continuar.', 'info', null);
        return;

      case 'help':
        setForceHints(true);
        respond(
          'Diz o produto e o preço. Para tirar: «tira o arroz». Para sair: «terminar».',
          'info',
          'Diz o produto e o preço, por exemplo: arroz, dois mil e quinhentos. Para tirar, diz: tira o arroz. Para sair, diz: terminar.',
        );
        return;

      case 'close':
        await close(false);
        return;

      case 'check':
        await close(true);
        return;

      case 'unknown':
        notUnderstood(command.text);
        return;
    }
  };

  const handleUtterance = async (text: string) => {
    const raw = text.trim();
    if (!raw) return;
    setHeard(raw);

    // Resposta a "Qual?" (vários produtos parecidos)
    const question = askWhich.current;
    if (question) {
      askWhich.current = null;
      const number = onlyNumber(raw);
      const pick =
        number && number >= 1 && number <= question.candidates.length
          ? question.candidates[number - 1]
          : findBestMatch(question.candidates, raw, (item) => item.name, 0.4).best;
      if (pick) {
        await removeOne(pick, question.quantity);
        return;
      }
    }

    await run(interpret(raw), raw);
  };
  /** Só o preço (tocou no campo "Preço"): qualquer número dito é o preço. */
  const handlePrice = async (text: string) => {
    setHeard(text);
    const command = interpret(text);
    const price =
      command.type === 'price' ? command.price : command.type === 'add' && command.price ? command.price : onlyNumber(text);
    if (price && price > 0) {
      await run({ type: 'price', price, correction: false }, text);
      return;
    }
    playSound('notUnderstood');
    flash('error');
    respond('Não percebi o preço. Diz, por exemplo: «dois mil e quinhentos».', 'error', 'Não percebi o preço.');
  };

  /** Só o nome (tocou no campo "Produto"): substitui o nome do rascunho. */
  const handleName = async (text: string) => {
    setHeard(text);
    const command = interpret(text);
    if (command.type === 'add') {
      setDraft(null);
      await run(command, text);
      return;
    }
    const name = text.trim().replace(/[.!?]+$/, '');
    const pending = draftRef.current;
    setDraft({ name: name.charAt(0).toLocaleUpperCase('pt') + name.slice(1), quantity: pending?.quantity ?? 1 });
    playSound('ask');
    respond(`${name}: qual é o preço?`, 'info', `${name}. Qual é o preço?`);
  };

  /** Depois de responder, volta a ouvir sozinho (se o sistema deixar). */
  const listenAgain = async () => {
    await speechDone.current;
    await new Promise((resolve) => setTimeout(resolve, RELISTEN_DELAY_MS));
    if (!visibleRef.current || menuOpenRef.current || autoBlocked.current || autoRefused.current) return;
    if (!prefsRef.current.autoListen || emptyTurns.current >= 2) return;
    turn.listen('any', { auto: true });
  };

  const onPhrase = async (text: string, mode: TurnMode, auto: boolean) => {
    if (!visibleRef.current) return;
    if (!text) {
      emptyTurns.current += 1;
      if (auto && emptyTurns.current < 2) {
        void listenAgain();
        return;
      }
      respond(auto ? 'Toca no agente quando quiseres falar.' : 'Não ouvi nada. Toca no agente e fala.', 'info', null);
      return;
    }
    emptyTurns.current = 0;
    if (mode === 'price') await handlePrice(text);
    else if (mode === 'name') await handleName(text);
    else await handleUtterance(text);
    void listenAgain();
  };

  // O motor de voz chama sempre a versão mais recente
  // eslint-disable-next-line react-hooks/refs
  phraseRef.current = (text, mode, auto) => void onPhrase(text, mode, auto);
  // eslint-disable-next-line react-hooks/refs
  refusedRef.current = () => {
    // Este telemóvel só liga o microfone com um toque (iPhone): não insistir nesta sessão.
    // A resposta no ecrã fica; o estado no topo e o microfone no agente pedem o toque.
    autoRefused.current = true;
  };

  // ── Abrir ──────────────────────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    open: () => {
      if (visibleRef.current) return;
      // Tudo dentro do toque: som, voz e microfone (regras do iPhone)
      playSound('smartOn');
      unlock(['beep', 'remove', 'notUnderstood', 'ask', 'smartOff']);
      speechOut.warmUp();
      autoBlocked.current = false;
      autoRefused.current = false;
      emptyTurns.current = 0;
      visibleRef.current = true;
      menuOpenRef.current = false;

      const list = actions.getItems();
      const spent = totalOf(list);
      budgetWarned.current = { near: !!budget && spent >= budget * 0.8, over: !!budget && spent > budget };
      undoStack.current = [];
      askWhich.current = null;
      unknownCount.current = 0;
      lastItemId.current = list[list.length - 1]?.id ?? null;
      setDraft(null);
      setHeard('');
      setEditing(false);
      setMenu(false);
      setForceHints(false);
      setVisible(true);

      if (!prefsRef.current.introSeen && prefsRef.current.voiceReplies) {
        // 1.ª vez: apresenta-se e só depois ouve
        updatePrefs({ introSeen: true });
        respond(
          'Olá! Diz o produto e o preço.',
          'info',
          'Olá! Diz o produto e o preço. Por exemplo: arroz, dois mil e quinhentos.',
        );
        void listenAgain();
      } else {
        if (!prefsRef.current.introSeen) updatePrefs({ introSeen: true });
        respond('Diz o produto e o preço.', 'info', null);
        turn.listen('any');
      }
    },
  }));

  /** Tocar no agente: a ouvir → termina a frase já; parado → ouve (e volta a ouvir sozinho). */
  const onOrbPress = (mode: TurnMode = 'any') => {
    if (turn.state === 'listening' || turn.state === 'hearing') {
      // Tocou num campo antes de falar: passa a ouvir só esse campo
      if (mode !== 'any' && turn.mode !== mode && !turn.interim) {
        turn.switchMode(mode);
        return;
      }
      turn.finish();
      return;
    }
    if (turn.state === 'starting' || turn.state === 'processing') return;
    autoBlocked.current = false;
    emptyTurns.current = 0;
    turn.listen(mode);
  };

  // ── Ecrã ───────────────────────────────────────────────────────────────
  if (!visible) return null;

  const hasItems = items.length > 0;
  const listening = turn.state === 'listening' || turn.state === 'hearing';
  const turnMood: OrbMood =
    turn.state === 'hearing'
      ? 'hearing'
      : turn.state === 'listening'
        ? 'listening'
        : turn.state === 'starting' || turn.state === 'processing'
          ? 'thinking'
          : speaking
            ? 'speaking'
            : 'ready';
  const mood = transientMood ?? turnMood;
  const orbSize = hasItems ? 84 : Math.round(Math.min(width * 0.62, height * 0.34, 280));
  const showHints = prefs.showHints || forceHints;
  const orbLabel = listening ? 'Terminar a frase' : 'Falar';
  const status =
    turn.state === 'starting'
      ? 'A ligar o microfone…'
      : listening
        ? turn.mode === 'price'
          ? 'Diz o preço'
          : turn.mode === 'name'
            ? 'Diz o nome'
            : 'A ouvir'
        : turn.state === 'processing'
          ? 'A pensar…'
          : speaking
            ? 'A responder'
            : 'Toca no agente para falar';

  // Avisos do microfone têm prioridade sobre a última resposta
  const shown = turn.error ? { text: turn.error, tone: 'error' as const, undoable: false } : reply;
  const caption = (
    <SmartCaption
      interim={turn.interim}
      heard={heard}
      reply={shown.text}
      tone={shown.tone}
      centered={!hasItems}
      onUndo={shown.undoable ? () => void undo() : undefined}
    />
  );

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => void close(false)}
    >
      <View style={[styles.root, WEB_BLUR, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 12) }]}>
        {/* Topo: fechar · estado · dicas · menu */}
        <View style={styles.top}>
          <TopButton icon="close" label="Fechar o modo inteligente" onPress={() => void close(false)} />
          <View style={styles.status} accessibilityLiveRegion="polite">
            <View style={[styles.dot, { backgroundColor: listening ? SMART.live : SMART.textFaint }]} />
            <Text style={styles.statusText} numberOfLines={1}>
              {status}
            </Text>
          </View>
          <TopButton
            icon={showHints ? 'eye' : 'eye-off-outline'}
            label={showHints ? 'Esconder dicas' : 'Mostrar dicas'}
            active={showHints}
            onPress={() => {
              setForceHints(false);
              updatePrefs({ showHints: !showHints });
            }}
          />
          <TopButton icon="ellipsis-horizontal" label="Mais opções" active={menuOpen} onPress={() => setMenu(!menuOpen)} />
        </View>

        {/* Total sempre à vista */}
        {hasItems ? (
          <View style={styles.summary} accessible accessibilityLabel={`Total ${formatKz(total)}, ${plural(items.length, 'produto', 'produtos')}`}>
            <Text style={styles.total}>{formatKz(total)}</Text>
            <Text style={styles.count}>{plural(items.length, 'produto', 'produtos')}</Text>
            {budget ? <BudgetBar total={total} budget={budget} /> : null}
          </View>
        ) : null}

        {hasItems ? (
          <>
            <View style={styles.flex}>
              <SmartItemList
                items={items}
                highlightId={highlightId}
                editing={editing}
                onQuantity={(item, delta) => {
                  pushUndo();
                  const quantity = Math.max(1, item.quantity + delta);
                  void actions.persist(actions.getItems().map((it) => (it.id === item.id ? { ...it, quantity } : it)));
                }}
                onRemove={(item) => void removeOne(item)}
              />
            </View>
            {draft ? (
              <SmartDraft
                name={draft.name}
                quantity={draft.quantity}
                price={null}
                listening={listening ? turn.mode : null}
                onListenName={() => onOrbPress('name')}
                onListenPrice={() => onOrbPress('price')}
              />
            ) : null}
            <View style={styles.dock}>
              <AgentOrb mood={mood} size={orbSize} pulseKey={turn.interim} onPress={() => onOrbPress()} accessibilityLabel={orbLabel} />
              <View style={styles.flex}>{caption}</View>
            </View>
            {showHints ? <SmartHints compact /> : null}
          </>
        ) : (
          <View style={styles.empty}>
            <AgentOrb mood={mood} size={orbSize} pulseKey={turn.interim} onPress={() => onOrbPress()} accessibilityLabel={orbLabel} />
            {caption}
            {draft ? (
              <View style={styles.draftEmpty}>
                <SmartDraft
                  name={draft.name}
                  quantity={draft.quantity}
                  price={null}
                  listening={listening ? turn.mode : null}
                  onListenName={() => onOrbPress('name')}
                  onListenPrice={() => onOrbPress('price')}
                />
              </View>
            ) : null}
            {showHints ? <SmartHints /> : null}
          </View>
        )}

        {menuOpen ? (
          <SmartMenu
            autoListen={prefs.autoListen}
            voiceReplies={prefs.voiceReplies}
            showHints={prefs.showHints}
            editing={editing}
            hasItems={hasItems}
            onCommand={(text) => {
              setMenu(false);
              void onPhrase(text, 'any', false);
            }}
            onToggleAuto={(value) => {
              autoBlocked.current = false;
              updatePrefs({ autoListen: value });
            }}
            onToggleVoice={(value) => updatePrefs({ voiceReplies: value })}
            onToggleHints={(value) => {
              setForceHints(false);
              updatePrefs({ showHints: value });
            }}
            onToggleEdit={() => {
              setEditing(!editing);
              setMenu(false);
            }}
            onCheck={() => void close(true)}
            onClose={() => setMenu(false)}
          />
        ) : null}
      </View>
    </Modal>
  );
}

function BudgetBar({ total, budget }: { total: number; budget: number }) {
  const ratio = total / budget;
  const color = ratio > 1 ? SMART.danger : ratio >= 0.8 ? SMART.warning : SMART.success;
  return (
    <View style={styles.budget} accessibilityLabel={`Orçamento: ${formatKz(total)} de ${formatKz(budget)}`}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.min(100, ratio * 100)}%`, backgroundColor: color }]} />
      </View>
      <Text style={[styles.budgetText, ratio >= 0.8 && { color }]}>
        {ratio > 1 ? `Passaste ${formatKz(total - budget)}` : `de ${formatKz(budget)}`}
      </Text>
    </View>
  );
}

/** Desfoca o carrinho por trás (só na web; no telemóvel o fundo é quase opaco). */
const WEB_BLUR: ViewStyle =
  Platform.OS === 'web' ? ({ backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' } as unknown as ViewStyle) : {};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: SMART.backdrop, gap: 8 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12 },
  status: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: SMART.textMuted },
  summary: { alignItems: 'center', paddingHorizontal: 16, gap: 2 },
  total: { fontSize: 34, lineHeight: 40, fontWeight: '800', color: SMART.text, fontVariant: ['tabular-nums'] },
  count: { fontSize: 13, lineHeight: 18, color: SMART.textMuted },
  budget: { width: '100%', maxWidth: 360, gap: 4, marginTop: 6, alignItems: 'center' },
  track: { width: '100%', height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  budgetText: { fontSize: 13, lineHeight: 18, color: SMART.textMuted, fontVariant: ['tabular-nums'] },
  dock: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingBottom: 24 },
  draftEmpty: { alignSelf: 'stretch' },
});
