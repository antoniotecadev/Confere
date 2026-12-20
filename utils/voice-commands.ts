/**
 * Intérprete de ordens faladas do modo inteligente. Sem IA: regras de português (de Angola),
 * avaliadas por ordem de prioridade. Funções puras, para se poderem testar fora da app.
 *
 * Ex.: "arroz 2500" → adicionar · "3 latas de atum a 800" → adicionar 3 · "tira o arroz" → remover
 *      "não, é 2000" → corrigir preço · "quanto está?" → total · "terminar" → fechar
 */
import { isNumberToken, spokenTokensToPrice, tokenize } from './price';
import { normalize } from './text-match';

export type RemoveTarget = { kind: 'last' } | { kind: 'index'; index: number } | { kind: 'name'; query: string };

export type Command =
  /** Adicionar um produto. `price` null = ainda sem preço (o agente pergunta). */
  | { type: 'add'; name: string; price: number | null; quantity: number }
  /** Só um valor, ou "o preço é 800": completa o produto pendente ou corrige o último. */
  | { type: 'price'; price: number; target?: string; correction: boolean }
  /** "são 3" (definir) · "mais um" (somar). Sem `target` = último produto. */
  | { type: 'quantity'; mode: 'set' | 'add'; value: number; target?: string }
  /** "tira o arroz" · "tira um arroz" (quantity 1 = tirar só uma unidade). */
  | { type: 'remove'; target: RemoveTarget; quantity?: number }
  | { type: 'undo' }
  | { type: 'total' }
  | { type: 'count' }
  | { type: 'summary' }
  | { type: 'pause' }
  | { type: 'close' }
  | { type: 'check' }
  | { type: 'help' }
  /** Ruído ("ok", "hum", conversa à volta): não fazer nada. */
  | { type: 'ignore' }
  | { type: 'unknown'; text: string };

// ── Vocabulário ─────────────────────────────────────────────────────────────

/** Verbos de "adicionar" no início da frase ("bota leite", "põe arroz 2500"). */
const ADD_VERBS = new Set([
  'adiciona', 'adicionar', 'adicione', 'acrescenta', 'acrescentar', 'poe', 'por', 'coloca', 'colocar', 'bota', 'botar',
  'mete', 'meter', 'regista', 'registar', 'registra', 'junta', 'juntar', 'quero', 'levo', 'leva', 'comprei', 'compra',
  'peguei', 'tenho', 'mais',
]);
/** Embalagens: um número antes delas é quantidade ("3 latas de atum"). */
const PACKAGES = new Set([
  'lata', 'latas', 'garrafa', 'garrafas', 'pacote', 'pacotes', 'caixa', 'caixas', 'unidade', 'unidades', 'embalagem',
  'embalagens', 'saco', 'sacos', 'grade', 'grades', 'frasco', 'frascos', 'rolo', 'rolos', 'barra', 'barras', 'pecas',
  'peca', 'peça', 'peças', 'tabuleiro', 'tabuleiros', 'cartela', 'cartelas', 'fardo', 'fardos', 'x', 'vezes',
]);
/** Medidas: um número antes delas faz parte do nome ("arroz 5 kg"). */
const MEASURES: Record<string, string> = {
  kg: 'kg', kgs: 'kg', quilo: 'kg', quilos: 'kg', kilo: 'kg', kilos: 'kg', quilograma: 'kg', quilogramas: 'kg',
  g: 'g', gr: 'g', grama: 'g', gramas: 'g', l: 'L', lt: 'L', litro: 'L', litros: 'L', ml: 'ml', mililitros: 'ml',
  cl: 'cl', cm: 'cm', metro: 'm', metros: 'm',
};
/** Palavras que anunciam o preço ("arroz a 2500", "leite por 500", "custa 800"). */
const PRICE_BEFORE = new Set(['a', 'à', 'por', 'custa', 'custou', 'preco', 'preço', 'sai', 'saiu', 'vale', 'ao', 'valor']);
/** Palavras que confirmam que o número antes é preço ("2500 kz", "mil paus", "300 cada"). */
const PRICE_AFTER = new Set(['kz', 'kwanza', 'kwanzas', 'akz', 'paus', 'pau', 'cada', 'reais']);
/** Conectores que não fazem parte do nome quando ficam soltos nas pontas. */
const EDGE_FILLERS = new Set(['o', 'a', 'os', 'as', 'e', 'de', 'do', 'da', 'por', 'com', 'ao', 'à', 'um', 'uma', 'também', 'tambem', 'aí', 'ai']);

/** Ditos sem significado para a app (respostas ao agente, hesitações). */
const NOISE = /^(ok|okay|pronto|sim|nao|certo|isso|boa|bom|hum+|hmm+|ah+|eh+|ai|ya|yah|esta bem|ta bem|ta|beleza|obrigad[oa]?|entendido|perfeito|exacto|exato|olha|entao|bem)$/;

// ── Ordens fixas (o texto normalizado tem de ser só isto) ───────────────────

const CLOSE =
  /^(ok |pronto |entao |bom )?(terminar|termina|terminei|termino|fechar|fecha|sair|sai|acabei|acabamos|acabou|ja esta|ja acabei|e tudo|e so isso|e so|chega|fim|desligar|desliga|parar|para tudo)( (por hoje|obrigad[oa]|assistente|confere|isso|o modo|modo inteligente))*$/;
const PRONTO_OBRIGADO = /^(pronto|ok) obrigad[oa]$|^obrigad[oa] (pronto|ja esta|e tudo)$|^pronto (e tudo|ja esta|terminei|acabei|e so)$/;
const CHECK =
  /^(vamos |quero |agora |ja )?(terminar e |termina e |fechar e )?(conferir|confere|confirmar)( o talao| a conta| tudo)?$|^(estou|cheguei|ja estou) (na|a) caixa$|^vou pagar$/;
const PAUSE = /^(espera|espere|aguarda|pausa|pausar|para de ouvir|pare de ouvir|silencio|cala te|cala)( (ai|um pouco|um bocado|um momento|um minuto))?$/;
const UNDO =
  /^(desfaz|desfazer|desfaca|desfaz isso|volta atras|voltar atras|enganei me|me enganei|engano|anula|anular|anula isso|cancela isso|nao era isso|apaga isso|tira isso|errei|ups)$/;
const HELP = /^(ajuda|socorro|o que (e que )?(posso|devo) (dizer|fazer)|como (e que )?funciona|como (e que )?(uso|faco)|comandos|instruc(oes|ao))$/;
const TOTAL =
  /^(e )?(quanto (e que )?(esta|da|e|ficou|fica|vai|vou pagar|ja gastei|gastei|custa tudo|e o total|esta o total)|qual (e )?o total|o total|total|soma|quanto ja vai)( (ate agora|agora|ja|tudo|a conta|no total))*$/;
const COUNT = /^quant[oa]s (produtos|itens|artigos|coisas)( (tenho|ja tenho|estao|sao|ha|levo))?( no carrinho| na lista)?$/;
const SUMMARY =
  /^((le|ler|diz|dizer|repete|mostra)( me)? (a )?(lista|o carrinho|tudo))$|^o que (e que )?(eu )?(tenho|ja tenho|levo|esta) (no carrinho|na lista)$/;

const QUESTION = /^(quanto|quanta|quantos|quantas|qual|quais|onde|como|porque|por que|o que|sera|e que|sabes|podes|consegues)\b/;

// ── Ordens com complemento ──────────────────────────────────────────────────

const REMOVE = /^(tira|tirar|tire|remove|remover|remova|apaga|apagar|apague|elimina|eliminar|retira|retirar|exclui|cancela|nao quero|esquece)(?: (?:o|a|os|as))? (.+)$/;
const LAST_WORDS = /^(ultimo|ultima|isso|este|esta|esse|essa|anterior|o ultimo|a ultima)( produto| artigo| item)?$/;
const CORRECTION =
  /^(nao |nao e |nao foi )?(e|era|foi|corrige|corrigir|corrige para|muda para|muda o preco para|altera para|o preco e|o preco era|preco|custa|custou|afinal|afinal e|afinal custa)( (a|para|por))? (.+)$/;
const NAMED_PRICE = /^(o |a )?(.+?) (custa|custou|e a|esta a|sai a|sai por|e por) (.+)$/;
const SET_QTY = /^(sao|quantidade|ficam|fica|leva|levo|quero|poe|bota|mete) (.+?)( unidades| unidade)?$/;
const NAMED_QTY = /^(o |a )?(.+?) (sao|quantidade|ficam|fica|leva) (.+?)( unidades| unidade)?$/;
const MORE = /^(mais|outro|outra|mais outro|mais outra)( (.+?))?( unidades| unidade)?$/;

/** Valor de um texto que seja só número ("dois mil e quinhentos", "2.500 kz"); null se tiver palavras. */
export function onlyNumber(text: string): number | null {
  const tokens = tokenize(text).filter((t) => !PRICE_AFTER.has(t) && t !== 'e' && t !== 'de');
  if (!tokens.length || !tokens.every(isNumberToken)) return null;
  return spokenTokensToPrice(tokens);
}

/** Número pequeno para índices e quantidades ("3", "três", "o terceiro"). */
const ORDINALS: Record<string, number> = {
  primeiro: 1, primeira: 1, segundo: 2, segunda: 2, terceiro: 3, terceira: 3, quarto: 4, quarta: 4, quinto: 5,
  quinta: 5, sexto: 6, sexta: 6, setimo: 7, setima: 7, oitavo: 8, oitava: 8, nono: 9, nona: 9, decimo: 10, decima: 10,
};
function smallNumber(text: string): number | null {
  const n = normalize(text);
  if (n in ORDINALS) return ORDINALS[n];
  const value = onlyNumber(n);
  return value !== null && Number.isInteger(value) && value > 0 && value < 1000 ? value : null;
}

const capitalize = (text: string) => (text ? text.charAt(0).toLocaleUpperCase('pt') + text.slice(1) : text);

// ── Frase de produto: nome, quantidade, preço ───────────────────────────────

interface NumberGroup {
  start: number;
  end: number; // exclusivo
  value: number;
}

/** Junta palavras numéricas seguidas ("dois mil e quinhentos") em grupos com o seu valor. */
function numberGroups(tokens: string[]): NumberGroup[] {
  const groups: NumberGroup[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!isNumberToken(tokens[i]) || (tokens[i] === 'e' && !groups.length)) {
      i++;
      continue;
    }
    const start = i;
    let end = i + 1;
    // "mil e quinhentos": o "e" só continua o número se vier outro número a seguir
    while (end < tokens.length && (isNumberToken(tokens[end]) || (tokens[end] === 'e' && isNumberToken(tokens[end + 1] ?? '')))) {
      end++;
    }
    const value = spokenTokensToPrice(tokens.slice(start, end));
    if (value !== null) groups.push({ start, end, value });
    i = end;
  }
  return groups;
}

/** Formata um número para ficar no nome ("5 kg", "0,5 kg", "1,5 L"). */
const measureNumber = (value: number) => String(Math.round(value * 100) / 100).replace('.', ',');

export interface ParsedItem {
  name: string;
  price: number | null;
  quantity: number;
}

/**
 * Lê uma frase de produto: "arroz tio lucas 5 kg 4500" → Arroz tio lucas 5 kg, 4500.
 * "3 latas de atum a 800" → Atum, 3 × 800. "duas gasosas por 300 cada" → Gasosas, 2 × 300.
 */
export function parseItem(text: string): ParsedItem | null {
  let tokens = tokenize(text).filter((t) => t !== '×');
  // Verbo de adicionar no início ("bota leite") — mas não "mais" sozinho
  while (tokens.length > 1 && ADD_VERBS.has(normalize(tokens[0]))) tokens = tokens.slice(1);
  if (!tokens.length) return null;

  const groups = numberGroups(tokens);
  const role = new Map<NumberGroup, 'measure' | 'quantity' | 'price'>();
  const used = new Set<number>(); // índices de palavras que não entram no nome

  for (const group of groups) {
    const next = normalize(tokens[group.end] ?? '');
    const before = normalize(tokens[group.start - 1] ?? '');
    if (next in MEASURES) role.set(group, 'measure');
    else if (PACKAGES.has(next) || before === 'x' || before === 'vezes') role.set(group, 'quantity');
    else if (PRICE_AFTER.has(next) || PRICE_BEFORE.has(before)) role.set(group, 'price');
  }
  // Sem marcas: número no início é quantidade (se pequeno); o último número livre é o preço
  const free = groups.filter((g) => !role.has(g));
  if (free.length) {
    const first = free[0];
    if (first.start === 0 && free.length >= 1 && Number.isInteger(first.value) && first.value > 0 && first.value <= 50 && tokens.length > first.end) {
      // "3 leites 500" → quantidade 3; "2 arroz" → quantidade 2
      role.set(first, 'quantity');
    }
    const remaining = free.filter((g) => !role.has(g));
    if (remaining.length) role.set(remaining[remaining.length - 1], 'price');
  }

  let quantity = 1;
  let price: number | null = null;
  const nameParts: string[] = [];
  const measureAt = new Map<number, NumberGroup>();
  for (const group of groups) {
    const r = role.get(group);
    if (r === 'quantity') {
      quantity = Math.max(1, Math.round(group.value));
      for (let i = group.start; i < group.end; i++) used.add(i);
      const next = group.end;
      if (PACKAGES.has(normalize(tokens[next] ?? ''))) {
        used.add(next);
        if (normalize(tokens[next + 1] ?? '') === 'de') used.add(next + 1);
      }
      if (['x', 'vezes'].includes(normalize(tokens[group.start - 1] ?? ''))) used.add(group.start - 1);
    } else if (r === 'price') {
      price = group.value;
      for (let i = group.start; i < group.end; i++) used.add(i);
      if (PRICE_BEFORE.has(normalize(tokens[group.start - 1] ?? ''))) used.add(group.start - 1);
      for (let i = group.end; i < tokens.length && PRICE_AFTER.has(normalize(tokens[i])); i++) used.add(i);
    } else if (r === 'measure') {
      measureAt.set(group.start, group);
    } else {
      // Número sem papel (ex.: dois números livres no meio): fica no nome
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const measure = measureAt.get(i);
    if (measure) {
      nameParts.push(`${measureNumber(measure.value)} ${MEASURES[normalize(tokens[measure.end])]}`);
      i = measure.end; // salta também a palavra da medida
      continue;
    }
    if (PRICE_AFTER.has(normalize(tokens[i]))) continue;
    nameParts.push(tokens[i]);
  }
  while (nameParts.length && EDGE_FILLERS.has(nameParts[0])) nameParts.shift();
  while (nameParts.length && EDGE_FILLERS.has(nameParts[nameParts.length - 1])) nameParts.pop();

  const name = nameParts.join(' ').trim();
  // Um nome tem de ter pelo menos uma palavra com letras
  if (!/\p{L}{2,}/u.test(name)) return null;
  return { name: capitalize(name), price: price !== null && price > 0 ? price : null, quantity };
}

// ── Interpretação ───────────────────────────────────────────────────────────

/** Máximo de palavras numa frase de produto: mais do que isto é conversa à volta, não uma ordem. */
const MAX_ITEM_WORDS = 10;
/** Produto dito sem preço: nomes reais raramente passam de 5 palavras ("arroz tio lucas 5 kg"). */
const MAX_NAME_ONLY_WORDS = 5;
/** Palavras do nome sem números nem medidas ("Arroz tio lucas 5 kg" → 3). */
const nameWords = (name: string) =>
  name.split(' ').filter((word) => word && !/^\d/.test(word) && !/^(kg|g|l|ml|cl|cm|m)$/i.test(word)).length;

/**
 * O reconhecedor escreve milhares com espaço ou vírgula ("2 500", "12 500", "2,500"):
 * junta-os antes de interpretar, senão "2 500" seria lido como 2 e 500.
 */
export function joinThousands(raw: string): string {
  return raw
    .replace(/\b(\d{1,3})(?:[\u00a0\u202f ]\d{3})+\b/g, (match) => match.replace(/[\u00a0\u202f ]/g, ''))
    .replace(/\b(\d{1,3}),(\d{3})\b(?![.,]\d)/g, '$1$2');
}

/** Palavras que antecedem um preço dito sozinho: "é 2500", "a 2500", "por mil", "ficou 800". */
const PRICE_LEAD = /^(e|e a|e de|sao|fica|ficam|ficou|da|deu|foi|sai|sai a|sai por|vale|a|ao|por|de|preco|o preco e|valor|custa|custou|esta a|esta)\s+(.+)$/;
const QUANTITY_LEAD = new Set(['sao', 'fica', 'ficam']);

export function interpret(rawText: string): Command {
  rawText = joinThousands(rawText);
  const text = normalize(rawText);
  if (!text) return { type: 'ignore' };

  if (NOISE.test(text)) return { type: 'ignore' };
  if (CLOSE.test(text) || PRONTO_OBRIGADO.test(text)) return { type: 'close' };
  if (CHECK.test(text)) return { type: 'check' };
  if (PAUSE.test(text)) return { type: 'pause' };
  if (UNDO.test(text)) return { type: 'undo' };
  if (HELP.test(text)) return { type: 'help' };
  if (COUNT.test(text)) return { type: 'count' };
  if (SUMMARY.test(text)) return { type: 'summary' };
  if (TOTAL.test(text)) return { type: 'total' };

  // Perguntas não são produtos ("quanto custa o arroz?", "onde está o sal?")
  if (QUESTION.test(text)) return { type: 'unknown', text: rawText };

  // Só um valor: preço do produto pendente (ou do último sem preço)
  const bare = onlyNumber(text);
  if (bare !== null) return bare > 0 ? { type: 'price', price: bare, correction: false } : { type: 'ignore' };

  // Preço com palavra à frente: "são 2500", "a 800", "por mil" (mas "são 3" é quantidade)
  const lead = text.match(PRICE_LEAD);
  if (lead) {
    const value = onlyNumber(lead[2]);
    if (value !== null && value > 0 && !(QUANTITY_LEAD.has(lead[1]) && value <= 50 && Number.isInteger(value))) {
      return { type: 'price', price: value, correction: !['e', 'a', 'ao', 'por', 'de'].includes(lead[1]) };
    }
  }

  // Remover
  const remove = text.match(REMOVE);
  if (remove) {
    let rest = remove[2].trim();
    if (LAST_WORDS.test(rest)) return { type: 'remove', target: { kind: 'last' } };
    // "tira o 3" / "tira o número 3" / "tira o terceiro"
    const index = smallNumber(rest.replace(/^(numero|n) /, ''));
    if (index !== null) return { type: 'remove', target: { kind: 'index', index } };
    // "tira um arroz" / "tira 2 gasosas": tirar só unidades
    const unitMatch = rest.match(/^(um|uma|\d+|dois|duas|tres|quatro|cinco) (.+)$/);
    if (unitMatch) {
      const units = smallNumber(unitMatch[1]) ?? 1;
      rest = unitMatch[2].replace(/^(lata|latas|garrafa|garrafas|pacote|pacotes|unidade|unidades|caixa|caixas)( de)? /, '');
      return { type: 'remove', target: { kind: 'name', query: rest }, quantity: units };
    }
    return { type: 'remove', target: { kind: 'name', query: rest } };
  }

  // "mais um" / "outro" / "mais dois" (no último) · "mais um arroz" (no arroz)
  const more = text.match(MORE);
  if (more) {
    const rest = (more[3] ?? '').trim();
    if (!rest) return { type: 'quantity', mode: 'add', value: 1 };
    const numberOnly = smallNumber(rest);
    if (numberOnly !== null) return { type: 'quantity', mode: 'add', value: numberOnly };
    const split = rest.match(/^(um|uma|\d+|dois|duas|tres|quatro|cinco) (.+)$/);
    if (split) return { type: 'quantity', mode: 'add', value: smallNumber(split[1]) ?? 1, target: split[2] };
    if (more[1] !== 'mais') return { type: 'quantity', mode: 'add', value: 1, target: rest };
    // "mais arroz 500": é um produto
  }

  // Correcção de preço: "não, é 2000" / "corrige para 1500" / "o preço é 800"
  const correction = text.match(CORRECTION);
  if (correction) {
    const value = onlyNumber(correction[5]);
    if (value !== null && value > 0) return { type: 'price', price: value, correction: true };
  }
  // "o arroz custa 1500": preço de um produto já na lista (se não existir, o ecrã adiciona)
  const named = text.match(NAMED_PRICE);
  if (named) {
    const value = onlyNumber(named[4]);
    if (value !== null && value > 0) return { type: 'price', price: value, target: named[2], correction: true };
  }

  // Quantidade: "são 3" / "quantidade 2" / "o arroz são 3"
  const qty = text.match(SET_QTY);
  if (qty) {
    const value = smallNumber(qty[2]);
    if (value !== null) return { type: 'quantity', mode: 'set', value };
  }
  const namedQty = text.match(NAMED_QTY);
  if (namedQty) {
    const value = smallNumber(namedQty[4]);
    if (value !== null) return { type: 'quantity', mode: 'set', value, target: namedQty[2] };
  }

  // Por fim: é um produto?
  if (text.split(' ').length > MAX_ITEM_WORDS) return { type: 'unknown', text: rawText };
  const item = parseItem(rawText);
  // Só nome, sem preço, e muito comprido: é conversa, não um produto
  if (item && item.price === null && nameWords(item.name) > MAX_NAME_ONLY_WORDS) {
    return { type: 'unknown', text: rawText };
  }
  if (item) return { type: 'add', ...item };
  return { type: 'unknown', text: rawText };
}

/** Lista curta de exemplos (ajuda e dicas). */
export const EXAMPLES = {
  add: 'Arroz 2500',
  quantity: '3 latas de atum a 800',
  remove: 'Tira o arroz',
  total: 'Quanto está?',
  undo: 'Desfaz',
  close: 'Terminar',
} as const;
