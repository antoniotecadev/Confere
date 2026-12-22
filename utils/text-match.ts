/**
 * Comparação de texto falado com nomes de produtos: sem acentos, sem maiúsculas e tolerante aos
 * pequenos erros do reconhecimento de voz ("feijao" = "Feijão", "gasosas" = "Gasosa").
 */

/** Minúsculas, sem acentos, só letras/números/espaços ("Enganei-me!" → "enganei me"). */
export function normalize(text: string): string {
  return (text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.,\s]/g, ' ')
    // Só fica o ponto/vírgula entre dois algarismos ("2.500", "1,5"). Sem lookbehind (?<!…):
    // o Safari antes do iOS 16.4 nem consegue ler um ficheiro que o tenha, e a app não abria
    .replace(/[.,]/g, (mark, i: number, all: string) => (/\d/.test(all[i - 1] ?? '') && /\d/.test(all[i + 1] ?? '') ? mark : ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set(['o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'e', 'com']);

/** Singular simples: "gasosas" → "gasosa", "feijões"/"pães" → "feijao"/"pao". */
function singular(word: string): string {
  if (word.length <= 3) return word;
  if (/(oes|aes|aos)$/.test(word)) return word.slice(0, -3) + 'ao';
  return word.endsWith('s') ? word.slice(0, -1) : word;
}

/** Palavras significativas, no singular ("Os feijões" → ["feijao"]). */
export function keywords(text: string): string[] {
  return normalize(text)
    .split(' ')
    .filter((word) => word && !STOPWORDS.has(word))
    .map(singular);
}

/** Distância de edição (número de letras a trocar, tirar ou pôr). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

/** Duas palavras "são a mesma" se forem iguais ou quase (1 erro em palavras de 4+ letras, 2 em 8+). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const longest = Math.max(a.length, b.length);
  if (longest < 4) return false;
  return levenshtein(a, b) <= (longest >= 8 ? 2 : 1);
}

/** Semelhança entre 0 e 1 entre o que foi dito e o nome de um produto. */
export function similarity(query: string, name: string): number {
  const q = keywords(query);
  const n = keywords(name);
  if (!q.length || !n.length) return 0;
  if (q.join(' ') === n.join(' ')) return 1;
  const matched = q.filter((word) => n.some((other) => sameWord(word, other))).length;
  if (!matched) return 0;
  // Todas as palavras ditas existem no nome ("arroz" → "Arroz Tio Lucas"): forte, mas abaixo de igual
  const coverage = matched / q.length;
  const precision = matched / n.length;
  return coverage === 1 ? 0.75 + 0.2 * precision : 0.6 * coverage * (0.5 + 0.5 * precision);
}

export interface MatchResult<T> {
  /** O produto escolhido (quando não há dúvida). */
  best: T | null;
  /** Quando dois ou mais nomes são igualmente parecidos: perguntar qual. */
  ambiguous: T[];
}

/** Procura o produto cujo nome mais se parece com o que foi dito. */
export function findBestMatch<T>(items: T[], query: string, nameOf: (item: T) => string, minScore = 0.5): MatchResult<T> {
  const scored = items
    .map((item) => ({ item, score: similarity(query, nameOf(item)) }))
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return { best: null, ambiguous: [] };
  const top = scored[0];
  const ties = scored.filter((entry) => top.score - entry.score < 0.05);
  // Nomes iguais (o mesmo produto registado duas vezes) não são dúvida: fica o mais recente
  const distinct = new Set(ties.map((entry) => keywords(nameOf(entry.item)).join(' ')));
  if (ties.length > 1 && distinct.size > 1) {
    // Pela ordem da lista, para a pergunta soar natural ("o primeiro ou o segundo?")
    const tied = new Set(ties.map((entry) => entry.item));
    return { best: null, ambiguous: items.filter((item) => tied.has(item)) };
  }
  return { best: ties[ties.length - 1].item, ambiguous: [] };
}
