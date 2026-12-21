#!/usr/bin/env node
/* global __dirname */
/**
 * Corre depois de `expo export --platform web` (ver o script "build:web" no package.json).
 *
 * Injeta em dist/sw.js:
 *  - a lista de ficheiros a guardar logo na instalação (JS, CSS, fontes, imagens e páginas),
 *    para a app abrir rápido e offline logo depois de instalada;
 *  - uma versão derivada do conteúdo do build, para cada deploy limpar a cache antiga.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const DIST = path.resolve(__dirname, '..', 'dist');
const SW_FILE = path.join(DIST, 'sw.js');

// Não vale a pena guardar à partida: só o ecrã de arranque do próprio iPhone é usado,
// e as páginas de administração não fazem parte da app dos clientes.
// O leitor de etiquetas (ocr/, ~21 MB) só é descarregado quando a pessoa abre a câmara.
const SKIP = [/^splash\/iphone-/, /\[/, /^\(/, /^admin\//, /^_expo\/\.routes\.json$/, /^sw\.js$/, /^_sitemap/, /^\+not-found/, /^metadata\.json$/, /\.map$/, /^ocr\//];

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** Caminho de ficheiro → URL servido (páginas sem ".html", "index" → pasta). */
function toUrl(relative) {
  let url = '/' + relative.split(path.sep).join('/');
  if (url.endsWith('/index.html')) url = url.slice(0, -'index.html'.length);
  else if (url.endsWith('.html')) url = url.slice(0, -'.html'.length);
  return encodeURI(url);
}

if (!fs.existsSync(SW_FILE)) {
  console.error('[sw-precache] dist/sw.js não existe. Corre primeiro: npx expo export --platform web');
  process.exit(1);
}

// O próprio service worker entra na versão: mudar só a estratégia de cache também conta como versão nova
const hash = crypto.createHash('sha256').update(fs.readFileSync(SW_FILE));
const urls = [];
let bytes = 0;

for (const file of walk(DIST).sort()) {
  const relative = path.relative(DIST, file);
  if (SKIP.some((re) => re.test(relative.split(path.sep).join('/')))) continue;
  const content = fs.readFileSync(file);
  hash.update(relative).update(content);
  bytes += content.length;
  urls.push(toUrl(relative));
}

const version = hash.digest('hex').slice(0, 12);
let sw = fs.readFileSync(SW_FILE, 'utf8');
// O marcador vem seguido da lista por omissão (usada em desenvolvimento), que é substituída inteira
const LIST_MARKER = /\/\*__PRECACHE_URLS__\*\/\s*\[[^\]]*\]/;
if (!sw.includes('__BUILD_VERSION__') || !LIST_MARKER.test(sw)) {
  console.error('[sw-precache] Marcadores não encontrados em dist/sw.js');
  process.exit(1);
}
sw = sw.replace('__BUILD_VERSION__', version).replace(LIST_MARKER, JSON.stringify(urls, null, 2));
fs.writeFileSync(SW_FILE, sw);

console.log(
  `[sw-precache] versão ${version}: ${urls.length} ficheiros, ${(bytes / 1024 / 1024).toFixed(1)} MB guardados na instalação`
);
