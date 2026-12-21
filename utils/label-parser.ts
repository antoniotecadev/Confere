/**
 * Lê o nome e o preço de uma etiqueta de prateleira a partir do texto reconhecido na foto.
 *
 * Funciona com qualquer motor de OCR (ML Kit no telemóvel, PaddleOCR no browser): só precisa
 * de pedaços de texto com a posição e o tamanho na imagem.
 *
 * Regras (sem IA, pensadas para as etiquetas dos supermercados de Angola):
 *  - O preço é o número com letra maior (é sempre o destaque da etiqueta); "Kz"/"AKZ" e
 *    as casas decimais ",00" dão-lhe mais confiança. Códigos de barras, datas e pesos
 *    ("5KG", "400G") não contam; o preço por quilo ("Preço/Kg") só se não houver outro.
 *  - O nome é a linha de texto mais próxima acima do preço (ou ao lado, se não houver nada
 *    acima); se continuar na linha de baixo com o mesmo tamanho de letra, junta as duas.
 */

export type TextBlock = { text: string; x: number; y: number; width: number; height: number };

export type LabelReading = { name: string; price: number };

type Line = TextBlock & { cx: number; cy: number };

const MIN_PRICE = 10;
const MAX_PRICE = 2_000_000;

/** Palavras que aparecem nas etiquetas mas não são o nome do produto. */
const NOISE_WORDS =
  /^(preco|preço|pvp|p\.v\.p\.?|promo|promocao|promoção|oferta|desconto|iva|kz|akz|aoa|kwanzas?|unid(ade)?|un|und|uni|ref|cod|codigo|código|valido|válido|ate|até|por|cada|novo|super|preco\/kg|preço\/kg|kg|lt|und\.)$/i;

const BARCODE = /\d{8,}/;
const DATE = /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/;
/** Preço por quilo/litro: só conta se não houver outro preço na etiqueta. */
const PER_UNIT = /\/\s*(kg|g|l|lt)\b|\bpor\s+(kg|quilo|litro)\b/i;
/** Número seguido de unidade de medida: faz parte do nome, não é preço. */
const MEASURE = /\d+(?:[.,]\d+)?\s*(kg|g|gr|grs|mg|l|lt|ml|cl|cm|mm|m|un|und|uni|x)\b/gi;
/** Valor em dinheiro: "2.500,00", "1 200,00", "4320,50", "1,850.00", "450". */
const MONEY = /\d{1,3}(?:[ .,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g;
/** Pedaços pequenos que acompanham o preço na mesma linha. */
const SMALL_TAG = /^(a?kz|aoa|kwanzas?|\/?\s*(kg|un|und|l|lt)|,\d{2}|\d{2})$/i;
const CURRENCY = /\b(a?kz|aoa|kwanzas?)\b/i;

/** Converte o texto de um preço impresso num número ("2.500,00" → 2500, "1,850.00" → 1850). */
export function parseLabelPrice(raw: string): number {
  let s = raw.replace(/\s+/g, ' ').trim();
  // Separadores de milhar com espaço: "1 200,00" → "1200,00"
  s = s.replace(/(\d) (?=\d{3}\b)/g, '$1');
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  const decimalAt = Math.max(lastComma, lastDot);
  // Só é decimal se o último separador tiver 1 ou 2 dígitos depois ("2.500" é dois mil e quinhentos)
  const hasDecimals = decimalAt >= 0 && /^\d{1,2}$/.test(s.slice(decimalAt + 1));
  const integerPart = (hasDecimals ? s.slice(0, decimalAt) : s).replace(/[.,\s]/g, '');
  const decimals = hasDecimals ? s.slice(decimalAt + 1) : '';
  const value = parseFloat(decimals ? `${integerPart}.${decimals}` : integerPart);
  return Number.isFinite(value) ? value : 0;
}

/** Junta os pedaços de texto que estão na mesma linha (o OCR pode separar "2.500,00" de "Kz"). */
export function groupLines(blocks: TextBlock[]): Line[] {
  const sorted = blocks
    .map((b) => ({ ...b, text: b.text.replace(/\s+/g, ' ').trim() }))
    .filter((b) => b.text && b.width > 0 && b.height > 0)
    .sort((a, b) => a.y + a.height / 2 - (b.y + b.height / 2));

  const lines: TextBlock[][] = [];
  for (const block of sorted) {
    const center = block.y + block.height / 2;
    const line = lines.find((parts) => {
      const ref = parts[0];
      const refCenter = ref.y + ref.height / 2;
      const sameRow = Math.abs(refCenter - center) < Math.min(ref.height, block.height) * 0.5;
      if (!sameRow) return false;
      // Letra de tamanho parecido é a mesma linha; o "Kz" pequeno ao lado do preço grande também.
      // Um nome em letra pequena ao lado do preço é outra linha.
      const similar = Math.max(ref.height, block.height) / Math.min(ref.height, block.height) < 1.6;
      return similar || parts.some((p) => SMALL_TAG.test(p.text)) || SMALL_TAG.test(block.text);
    });
    if (line) line.push(block);
    else lines.push([block]);
  }

  return lines.map((parts) => {
    parts.sort((a, b) => a.x - b.x);
    const x = Math.min(...parts.map((p) => p.x));
    const y = Math.min(...parts.map((p) => p.y));
    const right = Math.max(...parts.map((p) => p.x + p.width));
    const bottom = Math.max(...parts.map((p) => p.y + p.height));
    return {
      text: parts.map((p) => p.text).join(' '),
      x,
      y,
      width: right - x,
      // A altura da linha é a do maior pedaço (o preço, não o "Kz")
      height: Math.max(...parts.map((p) => p.height)),
      cx: (x + right) / 2,
      cy: (y + bottom) / 2,
    };
  });
}

type PriceCandidate = { line: Line; value: number; score: number };

function priceCandidates(lines: Line[]): PriceCandidate[] {
  const found: PriceCandidate[] = [];
  for (const line of lines) {
    const perUnit = PER_UNIT.test(line.text);
    const cleaned = line.text
      .replace(DATE, ' ')
      .replace(/\d{8,}/g, ' ')
      .replace(MEASURE, ' ')
      .replace(/\d+\s*%/g, ' ');
    const hasCurrency = CURRENCY.test(cleaned);
    for (const match of cleaned.matchAll(MONEY)) {
      const value = parseLabelPrice(match[0]);
      if (!(value >= MIN_PRICE && value <= MAX_PRICE)) continue;
      const hasDecimals = /[.,]\d{2}$/.test(match[0]);
      // Letra grande é o sinal mais forte; moeda e ",00" desempatam
      const score = line.height * (hasCurrency ? 1.4 : 1) * (hasDecimals ? 1.15 : 1) * (perUnit ? 0.5 : 1);
      found.push({ line, value, score });
    }
  }
  return found.sort((a, b) => b.score - a.score);
}

function isNameLike(text: string): boolean {
  if (BARCODE.test(text) || DATE.test(text) || PER_UNIT.test(text)) return false;
  // Linhas com um valor em dinheiro ("De 3.000,00") são preços antigos, não o nome
  if (/\d[.,]\d{2}\b/.test(text.replace(MEASURE, ' '))) return false;
  const words = text.split(' ').filter((w) => !NOISE_WORDS.test(w.replace(/[:.]$/, '')));
  const letters = words.join(' ').replace(/[^a-zà-ÿ]/gi, '');
  return letters.length >= 3;
}

/** Limpa o nome: tira palavras de etiqueta ("PREÇO", "PVP") e escreve com maiúscula em cada palavra. */
export function prettyLabelName(text: string): string {
  const words = text
    .replace(/[|_*#•·]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !NOISE_WORDS.test(w.replace(/[:.]$/, '')));
  return words
    .map((word, index) => {
      const lower = word.toLocaleLowerCase('pt');
      // Medidas: "5KG" → "5kg", "1L" → "1L"
      const measure = lower.match(/^(\d+(?:[.,]\d+)?)(kg|g|gr|mg|ml|cl|l|lt|un)$/);
      if (measure) return measure[1] + (measure[2] === 'l' || measure[2] === 'lt' ? 'L' : measure[2]);
      if (index > 0 && /^(de|da|do|das|dos|e|com|sem|para|em)$/.test(lower)) return lower;
      return lower.charAt(0).toLocaleUpperCase('pt') + lower.slice(1);
    })
    .join(' ')
    .trim();
}

function findName(lines: Line[], priceLine: Line): string {
  const candidates = lines
    .filter((line) => line !== priceLine && isNameLike(line.text))
    .map((line) => {
      const above = priceLine.cy - line.cy; // > 0: a linha está acima do preço
      const horizontal = Math.abs(priceLine.cx - line.cx);
      // Acima do preço é o normal; ao lado ou abaixo só se não houver mais nada
      const position = above > 0 ? above : Math.abs(above) * 3 + priceLine.height * 4;
      // Letra média/grande é mais provável ser o nome do que o texto miúdo
      const sizeBonus = Math.min(line.height, priceLine.height) * 0.8;
      return { line, score: position + horizontal * 0.3 - sizeBonus };
    })
    .sort((a, b) => a.score - b.score);
  if (!candidates.length) return '';

  // Nome em várias linhas: junta as linhas vizinhas com letra parecida que ficam acima do preço
  const best = candidates[0].line;
  const isContinuation = (line: Line, from: Line) =>
    line !== priceLine &&
    line.cy < priceLine.cy &&
    Math.abs(line.height - from.height) < from.height * 0.3 &&
    Math.abs(line.cy - from.cy) < from.height * 1.8 &&
    isNameLike(line.text);
  const parts = [best];
  for (let first = best; ; ) {
    const above = lines.find((line) => !parts.includes(line) && line.cy < first.cy && isContinuation(line, first));
    if (!above) break;
    parts.unshift(above);
    first = above;
  }
  for (let last = best; ; ) {
    const below = lines.find((line) => !parts.includes(line) && line.cy > last.cy && isContinuation(line, last));
    if (!below) break;
    parts.push(below);
    last = below;
  }
  return prettyLabelName(parts.slice(0, 3).map((line) => line.text).join(' '));
}

/** Devolve o nome e o preço lidos, ou `null` se não encontrar um preço. */
export function parseLabel(blocks: TextBlock[]): LabelReading | null {
  const lines = groupLines(blocks);
  if (!lines.length) return null;
  const [best] = priceCandidates(lines);
  if (!best) return null;
  return { price: best.value, name: findName(lines, best.line) };
}
