/**
 * Faz o parse de um preço digitado pelo utilizador em notação angolana/portuguesa.
 *
 * Regras:
 *  - Ponto seguido de exactamente 3 dígitos = separador de milhar  →  19.000 → 19000
 *  - Vírgula = separador decimal                                    →  19,50  → 19.50
 *  - Ponto seguido de 1 ou 2 dígitos = separador decimal           →  19.5   → 19.5
 *
 * Exemplos:
 *   parsePrice("19.000")      → 19000
 *   parsePrice("1.500.000")   → 1500000
 *   parsePrice("19.000,50")   → 19000.50
 *   parsePrice("19,50")       → 19.50
 *   parsePrice("19.5")        → 19.5
 *   parsePrice("")            → 0
 */
export function parsePrice(text: string): number {
  if (!text?.trim()) return 0;
  let s = text.trim();
  // Pontos seguidos de exactamente 3 dígitos são separadores de milhar
  s = s.replace(/\.(\d{3})(?=[\D,]|$)/g, '$1');
  // Vírgula é separador decimal
  s = s.replace(',', '.');
  return parseFloat(s) || 0;
}

/** Formata um valor para um campo de preço editável: "2500", "19,5". */
export function priceToInput(value: number): string {
  if (!value) return '';
  return String(Math.round(value * 100) / 100).replace('.', ',');
}

// ── Voz: converter números falados em português ────────────────────────────

const UNITS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, 'três': 3, tres: 3, quatro: 4, cinco: 5,
  seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, treze: 13,
  catorze: 14, quatorze: 14, quinze: 15, dezasseis: 16, dezesseis: 16, dezassete: 17,
  dezessete: 17, dezoito: 18, dezanove: 19, dezenove: 19, vinte: 20, trinta: 30,
  quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300,
  quatrocentos: 400, quatrocentas: 400, quinhentos: 500, quinhentas: 500,
  seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700,
  oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900,
  meio: 0.5, meia: 0.5,
};
const MULTIPLIERS: Record<string, number> = {
  mil: 1_000, 'milhão': 1_000_000, milhao: 1_000_000, 'milhões': 1_000_000, milhoes: 1_000_000,
  'dúzia': 12, duzia: 12, 'dúzias': 12, duzias: 12,
};
// "paus" é como em Angola também se diz kwanzas ("mil paus")
const FILLER = new Set(['e', 'kz', 'kwanza', 'kwanzas', 'akz', 'paus', 'pau', 'de', 'por']);
const DECIMAL_WORDS = new Set(['vírgula', 'virgula']);

export function isNumberToken(token: string): boolean {
  return /^\d[\d.,]*$/.test(token) || token in UNITS || token in MULTIPLIERS || DECIMAL_WORDS.has(token);
}

/** Junta tokens numéricos ("2", "mil", "e", "500") num valor. Devolve null se não houver número. */
function composeNumber(tokens: string[]): number | null {
  let total = 0;
  let current = 0;
  let found = false;
  for (const token of tokens) {
    if (FILLER.has(token)) continue;
    if (/^\d[\d.,]*$/.test(token)) {
      current += parsePrice(token);
      found = true;
    } else if (token in UNITS) {
      current += UNITS[token];
      found = true;
    } else if (token in MULTIPLIERS) {
      total += (current || 1) * MULTIPLIERS[token];
      current = 0;
      found = true;
    }
  }
  return found ? total + current : null;
}

/** Divide texto falado em palavras (minúsculas, com acentos; "2500kz" → "2500 kz"). */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/(\d)\s*kz\b/g, '$1 kz')
    .replace(/[^\p{L}\d.,\s]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/[.,]+$/, ''))
    .filter(Boolean);
}

/** Valor de uma sequência de palavras numéricas ("dois mil e quinhentos" → 2500). */
export function spokenTokensToPrice(tokens: string[]): number | null {
  const decimalAt = tokens.findIndex((t) => DECIMAL_WORDS.has(t));
  if (decimalAt === -1) return composeNumber(tokens);
  const integer = composeNumber(tokens.slice(0, decimalAt)) ?? 0;
  const decimalTokens = tokens.slice(decimalAt + 1);
  const decimal = composeNumber(decimalTokens);
  if (decimal === null) return integer;
  const digits = decimalTokens.find((t) => /^\d+$/.test(t))?.length ?? String(decimal).length;
  return integer + decimal / 10 ** digits;
}

/**
 * Extrai um preço de texto falado. Devolve o valor pronto para o campo ("2500", "10,5") ou "" se não houver número.
 * Ex.: "dois mil e quinhentos" → "2500"; "2.500 kwanzas" → "2500"; "dez vírgula cinco" → "10,5".
 */
export function extractPrice(text: string): string {
  const value = spokenTokensToPrice(tokenize(text ?? ''));
  return value === null ? '' : priceToInput(value);
}

/**
 * Separa nome e preço numa frase falada: "arroz tio lucas dois mil e quinhentos" →
 * { name: "Arroz tio lucas", price: "2500" }. Sem número, tudo é nome.
 */
export function parseSpokenItem(text: string): { name: string; price: string } {
  const tokens = tokenize(text ?? '');
  const firstNumber = tokens.findIndex(isNumberToken);
  const nameTokens = (firstNumber === -1 ? tokens : tokens.slice(0, firstNumber)).slice();
  // Tira só conectores soltos no fim ("arroz e" / "leite por"), mantendo "pão de forma"
  while (nameTokens.length > 1 && FILLER.has(nameTokens[nameTokens.length - 1])) nameTokens.pop();
  const name = nameTokens.join(' ');
  const price = firstNumber === -1 ? '' : extractPrice(tokens.slice(firstNumber).join(' '));
  return { name: name ? name.charAt(0).toUpperCase() + name.slice(1) : '', price };
}

/**
 * Formata um valor em Kwanzas para mostrar, sempre com o mesmo agrupamento:
 * 2500 → "2 500 Kz"; 19.5 → "19,50 Kz". (Não usa Intl: em pt-PT os números de 4 dígitos não são agrupados.)
 */
export function formatKz(value: number, options: { withUnit?: boolean } = {}): string {
  const { withUnit = true } = options;
  const safe = Number.isFinite(value) ? value : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const hasCents = Math.round(abs * 100) % 100 !== 0;
  const [intPart, decPart] = abs.toFixed(hasCents ? 2 : 0).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  const number = `${negative ? '−' : ''}${grouped}${decPart ? `,${decPart}` : ''}`;
  return withUnit ? `${number}\u00A0Kz` : number;
}
