/**
 * Verificação depois do build web: o código da app não pode ter nada que o Safari antigo (iPads
 * com iPadOS antes do 16.4) não consiga ler. Basta uma destas coisas num ficheiro para a app
 * inteira não arrancar (fica na splash com "A ligação está lenta").
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = 'dist/_expo/static/js/web';
const RULES = [
  // Expressões regulares com lookbehind: Safari 16.4+
  { name: 'lookbehind em expressão regular (?<= ou (?<!', pattern: /\(\?<[=!]/g },
  // Blocos static {} em classes: Safari 16.4+
  { name: 'bloco "static {" numa classe', pattern: /\bstatic\s*\{/g },
];

let problems = 0;
for (const file of readdirSync(DIR).filter((name) => name.endsWith('.js'))) {
  const code = readFileSync(join(DIR, file), 'utf8');
  for (const rule of RULES) {
    for (const match of code.matchAll(rule.pattern)) {
      problems++;
      const around = code.slice(Math.max(0, match.index - 100), match.index + 60).replace(/\s+/g, ' ');
      console.error(`[check-web-compat] ${file}: ${rule.name}\n  …${around}…`);
    }
  }
}
if (problems) {
  console.error(`[check-web-compat] ${problems} problema(s): o Safari antigo não abriria a app.`);
  process.exit(1);
}
console.log('[check-web-compat] OK: sem sintaxe que o Safari antigo não leia.');
