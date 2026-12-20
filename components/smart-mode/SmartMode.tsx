import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type { Ref } from 'react';
import { useCallback, useEffect, useImperativeHandle, useRef, useState, useSyncExternalStore } from 'react';
import { Modal, Platform, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAudioFeedback } from '@/context/AudioFeedbackProvider';
import { newItemId, totalOf, type useCartActions } from '@/hooks/use-cart-actions';
import { useVoiceSession, type VoiceSessionState } from '@/hooks/use-voice-session';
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

/** Sem resposta depois de dizer só o nome: o produto entra sem preço. */
const DRAFT_TIMEOUT_MS = 7000;
const KEEP_AWAKE_TAG = 'smart-mode';
/** Fotos de produtos tirados por voz: há mais tempo para "desfaz". */
const PHOTO_DELETE_MS = 120_000;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const STATUS: Partial<Record<VoiceSessionState, string>> = {
  starting: 'A ligar o microfone…',
  listening: 'A ouvir',
  hearing: 'A ouvir',
  paused: 'Em pausa',
  blocked: 'Toca no agente para falar',
  error: 'Microfone indisponível',
};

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

  const handleRef = useRef<(text: string) => void>(() => {});
  const session = useVoiceSession((text) => handleRef.current(text));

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
  const setDraft = (next: Draft | null) => {
    draftRef.current = next;
    setDraftState(next);
  };

  /** Mostra a resposta e (se ligado) di-la. `speech: null` = só escrita. */
  const respond = (text: string, tone: ReplyTone = 'info', speech: string | null = text, undoable = false) => {
    setReply({ text, tone, undoable });
    if (speech && prefsRef.current.voiceReplies) void session.speak(speech);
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
    session.stop();
    setVisible(false);
    setMenuOpen(false);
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
        session.pause();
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
  // O motor de voz chama sempre a versão mais recente
  // eslint-disable-next-line react-hooks/refs
  handleRef.current = (text) => void handleUtterance(text);

  // Rascunho sem preço: espera enquanto a pessoa fala; depois entra sem preço
  useEffect(() => {
    if (!draft) return;
    const timer = setTimeout(() => void commitDraft(), DRAFT_TIMEOUT_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, session.interim]);

  // ── Abrir ──────────────────────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    open: () => {
      if (visible) return;
      // Tudo dentro do toque: som, voz e microfone (regras do iPhone)
      playSound('smartOn');
      unlock(['beep', 'remove', 'notUnderstood', 'ask', 'smartOff']);
      speechOut.warmUp();
      session.start();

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
      setMenuOpen(false);
      setForceHints(false);
      setVisible(true);

      if (!prefsRef.current.introSeen) {
        updatePrefs({ introSeen: true });
        respond(
          'Olá! Diz o produto e o preço.',
          'info',
          'Olá! Diz o produto e o preço. Por exemplo: arroz, dois mil e quinhentos.',
        );
      } else {
        respond('Estou a ouvir.', 'info', null);
      }
    },
  }));

  const toggleMic = () => {
    if (speaking) {
      void speechOut.stop();
      return;
    }
    if (session.state === 'paused' || session.state === 'blocked' || session.state === 'error' || session.state === 'idle') {
      session.resume();
      respond('Estou a ouvir.', 'info', null);
    } else {
      session.pause();
      respond('Em pausa. Toca no agente para continuar.', 'info', null);
    }
  };

  // ── Ecrã ───────────────────────────────────────────────────────────────
  if (!visible) return null;

  const hasItems = items.length > 0;
  const sessionMood: OrbMood =
    session.state === 'paused'
      ? 'paused'
      : session.state === 'blocked' || session.state === 'error'
        ? 'blocked'
        : session.state === 'hearing'
          ? 'hearing'
          : session.state === 'listening'
            ? 'listening'
            : 'idle';
  const mood = transientMood ?? (speaking ? 'speaking' : sessionMood);
  const orbSize = hasItems ? 84 : Math.round(Math.min(width * 0.62, height * 0.34, 280));
  const showHints = prefs.showHints || forceHints;
  const live = session.state === 'listening' || session.state === 'hearing';
  const paused = session.state === 'paused' || session.state === 'blocked';
  const orbLabel = speaking ? 'Calar o agente' : paused || session.state === 'error' ? 'Ligar o microfone' : 'Pausar o microfone';

  // Avisos do microfone têm prioridade sobre a última resposta
  const shown =
    session.state === 'error' && session.error
      ? { text: session.error, tone: 'error' as const, undoable: false }
      : session.state === 'blocked'
        ? { text: 'Toca no agente para continuar a ouvir.', tone: 'warning' as const, undoable: false }
        : reply;
  const caption = (
    <SmartCaption
      interim={session.interim}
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
            <View style={[styles.dot, { backgroundColor: live ? SMART.live : SMART.textFaint }]} />
            <Text style={styles.statusText} numberOfLines={1}>
              {speaking ? 'A responder' : (STATUS[session.state] ?? 'Modo inteligente')}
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
          <TopButton icon="ellipsis-horizontal" label="Mais opções" active={menuOpen} onPress={() => setMenuOpen(!menuOpen)} />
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
            {draft ? <SmartDraft name={draft.name} quantity={draft.quantity} price={null} /> : null}
            <View style={styles.dock}>
              <AgentOrb mood={mood} size={orbSize} pulseKey={session.interim} onPress={toggleMic} accessibilityLabel={orbLabel} />
              <View style={styles.flex}>{caption}</View>
            </View>
            {showHints ? <SmartHints compact /> : null}
          </>
        ) : (
          <View style={styles.empty}>
            <AgentOrb mood={mood} size={orbSize} pulseKey={session.interim} onPress={toggleMic} accessibilityLabel={orbLabel} />
            {caption}
            {draft ? (
              <View style={styles.draftEmpty}>
                <SmartDraft name={draft.name} quantity={draft.quantity} price={null} />
              </View>
            ) : null}
            {showHints ? <SmartHints /> : null}
          </View>
        )}

        {menuOpen ? (
          <SmartMenu
            paused={paused || session.state === 'error'}
            voiceReplies={prefs.voiceReplies}
            showHints={prefs.showHints}
            editing={editing}
            hasItems={hasItems}
            onCommand={(text) => {
              setMenuOpen(false);
              void handleUtterance(text);
            }}
            onTogglePause={() => {
              setMenuOpen(false);
              toggleMic();
            }}
            onToggleVoice={(value) => updatePrefs({ voiceReplies: value })}
            onToggleHints={(value) => {
              setForceHints(false);
              updatePrefs({ showHints: value });
            }}
            onToggleEdit={() => {
              setEditing(!editing);
              setMenuOpen(false);
            }}
            onCheck={() => void close(true)}
            onClose={() => setMenuOpen(false)}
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
