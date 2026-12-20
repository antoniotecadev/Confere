import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import type { Ref } from 'react';
import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAudioFeedback } from '@/context/AudioFeedbackProvider';
import { newItemId, totalOf, type useCartActions } from '@/hooks/use-cart-actions';
import { usePushToTalk, type TalkMode, type TalkResult } from '@/hooks/use-push-to-talk';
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
  /** Abrir o modo (chamar dentro do toque, para o som de abertura tocar no iPhone). */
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

const KEEP_AWAKE_TAG = 'smart-mode';
/** Fotos de produtos tirados por voz: há mais tempo para "desfaz". */
const PHOTO_DELETE_MS = 120_000;

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Vibração curta ao começar a gravar (como no WhatsApp). */
function tick() {
  if (Platform.OS === 'web') {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.(12);
  } else {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

/**
 * Modo inteligente: regista os produtos por voz, a segurar e falar (como as mensagens de voz do
 * WhatsApp). Sem IA nem servidor: reconhecimento de voz do sistema + intérprete de frases em português.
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

  const visibleRef = useRef(false);
  const undoStack = useRef<CartItem[][]>([]);
  const lastItemId = useRef<string | null>(null);
  const askWhich = useRef<{ candidates: CartItem[]; quantity?: number } | null>(null);
  const unknownCount = useRef(0);
  const budgetWarned = useRef({ near: false, over: false });
  const moodTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const items = actions.cart?.items ?? [];
  const total = totalOf(items);

  const resultRef = useRef<(result: TalkResult) => void>(() => {});
  const talk = usePushToTalk((result) => resultRef.current(result));

  // ── Preferências ───────────────────────────────────────────────────────
  useEffect(() => {
    void loadSmartPrefs().then((loaded) => {
      prefsRef.current = loaded;
      setPrefs(loaded);
    });
  }, []);

  const updatePrefs = useCallback((patch: Partial<SmartModePrefs>) => {
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    setPrefs(next);
    void saveSmartPrefs(next);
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

  // ── Retorno no ecrã ────────────────────────────────────────────────────
  const setMenu = (open: boolean) => {
    if (open) talk.cancel();
    setMenuOpen(open);
  };

  const setDraft = (next: Draft | null) => {
    draftRef.current = next;
    setDraftState(next);
  };

  const respond = (text: string, tone: ReplyTone = 'info', undoable = false) => setReply({ text, tone, undoable });

  const flash = (mood: OrbMood) => {
    if (moodTimer.current) clearTimeout(moodTimer.current);
    setTransientMood(mood);
    moodTimer.current = setTimeout(() => setTransientMood(null), 700);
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
      return ' · Passaste o orçamento!';
    }
    if (spent >= budget * 0.8 && !budgetWarned.current.near) {
      budgetWarned.current.near = true;
      return ' · Já usaste 80% do orçamento';
    }
    return '';
  };

  const lastItem = (): CartItem | null => {
    const list = actions.getItems();
    return list.find((item) => item.id === lastItemId.current) ?? list[list.length - 1] ?? null;
  };

  const findItem = (query: string) => findBestMatch(actions.getItems(), query, (item) => item.name);

  const afterChange = (item: CartItem, text: string) => {
    lastItemId.current = item.id;
    highlight(item.id);
    playSound('beep');
    flash('success');
    const note = budgetNote();
    respond(text + note, note ? 'warning' : 'success', true);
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
      afterChange(updated, `${same.name}: agora são ${updated.quantity}`);
      return;
    }
    if (same && same.price === 0 && price) {
      const updated = { ...same, price, quantity: quantity > 1 ? quantity : same.quantity };
      await actions.persist(list.map((item) => (item.id === same.id ? updated : item)));
      afterChange(updated, `${same.name} — ${formatKz(price)}`);
      return;
    }

    const item: CartItem = { id: newItemId(), name, price: price ?? 0, quantity };
    await actions.persist([...list, item]);
    const label = quantity > 1 ? `${quantity} × ${name}` : name;
    afterChange(item, price ? `${label} — ${formatKz(price)}${quantity > 1 ? ' cada' : ''}` : `${label} — sem preço`);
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
      respond(`${item.name}: agora são ${updated.quantity}`, 'info', true);
      return;
    }
    await actions.removeItem(item, PHOTO_DELETE_MS);
    if (lastItemId.current === item.id) lastItemId.current = null;
    playSound('remove');
    respond(`Tirei da lista: ${item.name}`, 'info', true);
  };

  const undo = async () => {
    if (draftRef.current) {
      setDraft(null);
      playSound('remove');
      respond('Cancelado.');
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
    respond('Desfeito.');
  };

  const notUnderstood = (text: string) => {
    unknownCount.current += 1;
    if (unknownCount.current >= 2) setForceHints(true);
    playSound('notUnderstood');
    flash('error');
    respond(
      text.length > 40 ? 'Não percebi. Experimenta: «Arroz 2500».' : `Não percebi «${text}». Experimenta: «Arroz 2500».`,
      'error',
    );
  };

  const close = async (thenCheck: boolean) => {
    if (draftRef.current) await commitDraft();
    talk.cancel();
    visibleRef.current = false;
    setVisible(false);
    setMenu(false);
    setEditing(false);
    playSound('smartOff');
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
          // Só o nome: falta o preço
          setDraft({ name: command.name, quantity: command.quantity });
          playSound('ask');
          respond(`${command.name}: qual é o preço?`);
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
        afterChange(updated, `${target.name} — ${formatKz(command.price)}`);
        return;
      }

      case 'quantity': {
        const pending = draftRef.current;
        if (pending && !command.target) {
          const quantity = Math.max(1, command.mode === 'set' ? command.value : pending.quantity + command.value);
          setDraft({ ...pending, quantity });
          respond(`${quantity} × ${pending.name}: qual é o preço?`);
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
        afterChange(updated, `${target.name}: ${plural(quantity, 'unidade', 'unidades')}`);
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
          respond(`Qual? ${candidates.map((item, i) => `${i + 1}: ${item.name}`).join(' · ')}`);
        } else {
          flash('error');
          playSound('notUnderstood');
          respond(`Não encontrei «${target.query}» na lista.`, 'warning');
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
          left === null ? '' : left >= 0 ? ` · Ainda podes gastar ${formatKz(left)}` : ` · Passaste ${formatKz(-left)}`;
        respond(`Total: ${formatKz(spent)} · ${plural(list.length, 'produto', 'produtos')}${extra}`);
        return;
      }

      case 'count':
      case 'summary': {
        const list = actions.getItems();
        const units = list.reduce((sum, item) => sum + item.quantity, 0);
        respond(
          units === list.length
            ? `Tens ${plural(list.length, 'produto', 'produtos')} · ${formatKz(totalOf(list))}`
            : `Tens ${plural(list.length, 'produto', 'produtos')} (${plural(units, 'unidade', 'unidades')}) · ${formatKz(totalOf(list))}`,
        );
        return;
      }

      case 'pause':
        respond('Quando quiseres, segura o botão e fala.');
        return;

      case 'help':
        setForceHints(true);
        respond('Segura o botão, diz o produto e o preço e solta. Para tirar: «tira o arroz».');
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

  const handleUtterance = async (raw: string) => {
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

  /** Segurou no campo "Preço": qualquer número dito é o preço. */
  const handlePrice = async (text: string) => {
    const command = interpret(text);
    const price =
      command.type === 'price' ? command.price : command.type === 'add' && command.price ? command.price : onlyNumber(text);
    if (price && price > 0) {
      await run({ type: 'price', price, correction: false }, text);
      return;
    }
    playSound('notUnderstood');
    flash('error');
    respond('Não percebi o preço. Diz, por exemplo: «dois mil e quinhentos».', 'error');
  };

  /** Segurou no campo "Produto": substitui o nome do rascunho. */
  const handleName = async (text: string) => {
    const command = interpret(text);
    if (command.type === 'add') {
      setDraft(null);
      await run(command, text);
      return;
    }
    const name = text.trim().replace(/[.!?]+$/, '');
    const pending = draftRef.current;
    const capitalized = name.charAt(0).toLocaleUpperCase('pt') + name.slice(1);
    setDraft({ name: capitalized, quantity: pending?.quantity ?? 1 });
    playSound('ask');
    respond(`${capitalized}: qual é o preço?`);
  };

  /** Uma frase (ou ordem escrita). */
  const handle = async (text: string, mode: TalkMode) => {
    const raw = text.trim();
    if (!raw) return;
    setHeard(raw);
    if (mode === 'price') await handlePrice(raw);
    else if (mode === 'name') await handleName(raw);
    else await handleUtterance(raw);
  };

  // O microfone entrega sempre à versão mais recente
  // eslint-disable-next-line react-hooks/refs
  resultRef.current = ({ text, mode, tap }) => {
    if (!visibleRef.current) return;
    if (!text) {
      flash('error');
      respond(
        tap ? 'Segura o botão enquanto falas e solta no fim.' : 'Não ouvi nada. Segura, fala e só depois solta.',
        'warning',
      );
      return;
    }
    void handle(text, mode);
  };

  // ── Segurar e falar ────────────────────────────────────────────────────
  const hold = (mode: TalkMode = 'any') => {
    tick();
    talk.press(mode);
  };

  // ── Abrir ──────────────────────────────────────────────────────────────
  useImperativeHandle(ref, () => ({
    open: () => {
      if (visibleRef.current) return;
      playSound('smartOn');
      unlock(['beep', 'remove', 'notUnderstood', 'ask', 'smartOff']);
      visibleRef.current = true;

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
      setForceHints(!prefsRef.current.introSeen);
      setVisible(true);
      if (!prefsRef.current.introSeen) updatePrefs({ introSeen: true });
      respond('Segura o botão, diz o produto e o preço e solta.');
    },
  }));

  // ── Ecrã ───────────────────────────────────────────────────────────────
  if (!visible) return null;

  const hasItems = items.length > 0;
  const recording = talk.state === 'recording';
  const talkMood: OrbMood = recording
    ? 'recording'
    : talk.state === 'finishing'
      ? 'thinking'
      : 'ready';
  const mood = transientMood ?? talkMood;
  const orbSize = hasItems ? 96 : Math.round(Math.min(width * 0.56, height * 0.3, 240));
  const showHints = prefs.showHints || forceHints;
  const status = recording
    ? talk.live
      ? talk.mode === 'price'
        ? 'A ouvir o preço… solta para escrever'
        : talk.mode === 'name'
          ? 'A ouvir o nome… solta para escrever'
          : 'A ouvir… solta para escrever'
      : 'A ligar o microfone…'
    : talk.state === 'finishing'
      ? 'A escrever…'
      : 'Segura o botão e fala';

  const shown = talk.error ? { text: talk.error, tone: 'error' as const, undoable: false } : reply;
  const caption = (
    <SmartCaption
      interim={recording || talk.state === 'finishing' ? talk.text : ''}
      heard={heard}
      reply={recording ? '' : shown.text}
      tone={shown.tone}
      centered
      onUndo={shown.undoable && !recording ? () => void undo() : undefined}
    />
  );
  const orb = (
    <AgentOrb
      mood={mood}
      size={orbSize}
      pulseKey={talk.text}
      onPressIn={() => hold('any')}
      onPressOut={talk.release}
      accessibilityLabel="Segurar para falar"
      accessibilityHint="Segura, diz o produto e o preço e solta"
    />
  );
  const draftCard = draft ? (
    <SmartDraft
      name={draft.name}
      quantity={draft.quantity}
      price={null}
      listening={recording ? talk.mode : null}
      onHold={(field) => hold(field)}
      onRelease={talk.release}
    />
  ) : null;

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
            <View style={[styles.dot, { backgroundColor: recording && talk.live ? SMART.live : SMART.textFaint }]} />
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

        {hasItems ? (
          <>
            {/* Total sempre à vista */}
            <View
              style={styles.summary}
              accessible
              accessibilityLabel={`Total ${formatKz(total)}, ${plural(items.length, 'produto', 'produtos')}`}
            >
              <Text style={styles.total}>{formatKz(total)}</Text>
              <Text style={styles.count}>{plural(items.length, 'produto', 'produtos')}</Text>
              {budget ? <BudgetBar total={total} budget={budget} /> : null}
            </View>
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
            {draftCard}
            <View style={styles.captionDock}>{caption}</View>
            <View style={styles.orbDock}>{orb}</View>
            {showHints ? <SmartHints compact /> : null}
          </>
        ) : (
          <View style={styles.empty}>
            {orb}
            {caption}
            {draftCard ? <View style={styles.draftEmpty}>{draftCard}</View> : null}
            {showHints ? <SmartHints /> : null}
          </View>
        )}

        {menuOpen ? (
          <SmartMenu
            showHints={prefs.showHints}
            editing={editing}
            hasItems={hasItems}
            onCommand={(text) => {
              setMenu(false);
              void handle(text, 'any');
            }}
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
  statusText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: SMART.textMuted, flexShrink: 1 },
  summary: { alignItems: 'center', paddingHorizontal: 16, gap: 2 },
  total: { fontSize: 32, lineHeight: 38, fontWeight: '800', color: SMART.text, fontVariant: ['tabular-nums'] },
  count: { fontSize: 13, lineHeight: 18, color: SMART.textMuted },
  budget: { width: '100%', maxWidth: 360, gap: 4, marginTop: 6, alignItems: 'center' },
  track: { width: '100%', height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  budgetText: { fontSize: 13, lineHeight: 18, color: SMART.textMuted, fontVariant: ['tabular-nums'] },
  captionDock: { paddingHorizontal: 16 },
  orbDock: { alignItems: 'center', paddingVertical: 4 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingBottom: 24 },
  draftEmpty: { alignSelf: 'stretch' },
});
