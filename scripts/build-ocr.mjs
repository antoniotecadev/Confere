#!/usr/bin/env node
/**
 * Prepara a leitura de etiquetas no browser (PWA) em public/ocr/<versão>/:
 *  - worker.js: scripts/ocr/worker.js empacotado com o PaddleOCR e o ONNX Runtime (esbuild);
 *  - ort-wasm-simd-threaded.wasm: o motor, copiado de node_modules/onnxruntime-web;
 *  - det.ort, rec.ort, dict.txt: o modelo PP-OCRv6 tiny (Apache-2.0), descarregado uma vez
 *    e confirmado pelo SHA-256;
 *  - files.json: lista e tamanhos, para mostrar o progresso da primeira descarga.
 *
 * Corre antes de `expo export` e de `expo start --web` (ver package.json). A pasta
 * public/ocr/ não vai para o git: é gerada aqui.
 *
 * Ao mudar o modelo ou atualizar o ppu-paddle-ocr/onnxruntime-web, sobe VERSION aqui e em
 * utils/label-ocr.web.ts: os telemóveis descarregam a versão nova e apagam a antiga.
 */
import { build } from 'esbuild';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '1';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OCR_DIR = join(ROOT, 'public', 'ocr');
const OUT = join(OCR_DIR, VERSION);

// Modelos fixos num commit do repositório, para o build ser sempre igual
const MODEL_BASE = 'https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/b703cc4d45acb2fd6efa0f1de1abc2c6d2938730';
const MODELS = [
  {
    name: 'det.ort',
    url: `${MODEL_BASE}/detection/ort/PP-OCRv6_tiny_det.ort`,
    sha256: '2816e82d26a09d6af722492f80f3059d458377c084eca88f34d84ddf9b385580',
  },
  {
    name: 'rec.ort',
    url: `${MODEL_BASE}/recognition/ort/PP-OCRv6_tiny_rec.ort`,
    sha256: 'efc46adf1bde1e05b58748268abb0e71791bfa8616c435676bbca13d1ea47767',
  },
  {
    name: 'dict.txt',
    url: `${MODEL_BASE}/recognition/ppocrv6_tiny_dict.txt`,
    sha256: '2f3717bbd530b681b6db3be35cc485e8a41a932b9558b833986bf0894eb21f2d',
  },
];

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');
const fail = (message) => {
  console.error(`[build-ocr] ${message}`);
  process.exit(1);
};

// A app tem de procurar os ficheiros na mesma pasta
const appSide = readFileSync(join(ROOT, 'utils', 'label-ocr.web.ts'), 'utf8');
if (!appSide.includes(`'/ocr/${VERSION}/'`)) fail(`utils/label-ocr.web.ts não usa '/ocr/${VERSION}/'. Atualiza as duas versões juntas.`);

mkdirSync(OUT, { recursive: true });

// Versões antigas já não são servidas
for (const entry of readdirSync(OCR_DIR)) {
  if (entry !== VERSION) rmSync(join(OCR_DIR, entry), { recursive: true, force: true });
}

for (const model of MODELS) {
  const target = join(OUT, model.name);
  if (existsSync(target) && sha256(readFileSync(target)) === model.sha256) continue;
  console.log(`[build-ocr] a descarregar ${model.name}…`);
  const response = await fetch(model.url).catch((error) => fail(`sem acesso a ${model.url}: ${error.message}`));
  if (!response.ok) fail(`${model.url} respondeu ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (sha256(buffer) !== model.sha256) fail(`${model.name} não corresponde ao SHA-256 esperado`);
  writeFileSync(target, buffer);
}

const pkgDir = (pkg) => join(ROOT, 'node_modules', pkg);
const ortDist = pkgDir('onnxruntime-web');
copyFileSync(join(ortDist, 'dist', 'ort-wasm-simd-threaded.wasm'), join(OUT, 'ort-wasm-simd-threaded.wasm'));

const versions = ['ppu-paddle-ocr', 'onnxruntime-web'].map(
  (pkg) => `${pkg}@${JSON.parse(readFileSync(join(pkgDir(pkg), 'package.json'), 'utf8')).version}`
);
await build({
  entryPoints: [join(ROOT, 'scripts', 'ocr', 'worker.js')],
  outfile: join(OUT, 'worker.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020', 'safari16'],
  minify: true,
  legalComments: 'eof',
  // Só o motor WASM (sem WebGPU), com o código de arranque incluído: nada vem de CDNs
  alias: { 'onnxruntime-web': 'onnxruntime-web/wasm' },
  banner: { js: `/* Confere: leitor de etiquetas v${VERSION} (${versions.join(', ')}, PP-OCRv6 tiny) */` },
  logLevel: 'warning',
});

const files = ['ort-wasm-simd-threaded.wasm', ...MODELS.map((m) => m.name)].map((name) => ({
  name,
  bytes: statSync(join(OUT, name)).size,
}));
writeFileSync(join(OUT, 'files.json'), JSON.stringify({ version: VERSION, files }, null, 2));

const total = files.reduce((sum, f) => sum + f.bytes, 0) + statSync(join(OUT, 'worker.js')).size;
console.log(`[build-ocr] public/ocr/${VERSION}: ${(total / 1024 / 1024).toFixed(1)} MB (${versions.join(', ')})`);
