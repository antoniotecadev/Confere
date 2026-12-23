/**
 * confere-push — notificações da versão web (PWA) do Confere, no Cloudflare Workers.
 *
 * O browser não agenda notificações sozinho; por isso este Worker:
 *  - guarda as subscrições Web Push dos telemóveis (POST /subscribe, /unsubscribe), na base D1;
 *  - envia os lembretes de compras (os mesmos da app nativa) pelo Cron Trigger, às 10:00 de Angola;
 *  - envia o aviso de pagamento aprovado/recusado quando um administrador o pede (POST /notify),
 *    tanto por Web Push como pela Expo (app nativa) — o browser do painel não pode falar com a Expo;
 *  - recebe a foto do comprovativo de um carregamento (POST /payment) e avisa os administradores;
 *    o painel lê a foto com GET /receipt (só administradores). As fotos ficam 180 dias.
 *
 * Variáveis (wrangler.toml): VAPID_PUBLIC_KEY, VAPID_SUBJECT, FIREBASE_DB_URL, REMINDER_BATCH.
 * Segredo (wrangler secret put): VAPID_PRIVATE_JWK.
 */
import { b64urlToBytes, sendWebPush } from './webpush.js';

/** Angola não muda de hora: UTC+1 todo o ano. */
const ANGOLA_OFFSET_MS = 3600 * 1000;

// Os mesmos textos de services/NotificationService.ts (app nativa)
const REMINDERS = {
  FRIDAY: {
    title: 'Fim-de-semana de compras aí vem!',
    body: 'Já preparaste a lista? Abre o Confere e nunca mais pagues a mais no supermercado.',
  },
  SATURDAY: {
    title: 'Sábado é dia de abastecer!',
    body: 'Shoprite, Kero ou Candando hoje? Deixa o Confere conferir tudo no caixa por ti.',
  },
  SUNDAY: {
    title: 'Último dia para as compras da semana',
    body: 'Não saias de casa sem o Confere. Cada Kwanza conta!',
  },
  FIRST: {
    title: 'Mês novo, compras novas!',
    body: 'Já recebeste? Faz as compras do mês com o Confere e fica a par de tudo o que gastas.',
  },
  FIFTEENTH: {
    title: 'Metade do mês — como estão as compras?',
    body: 'Abre o Confere para ver as tuas estatísticas e saber quanto ainda podes gastar.',
  },
};

/** Lembrete de hoje (data de Angola), ou null. Dia 1 e 15 têm prioridade: uma notificação por dia. */
export function reminderFor(date) {
  const day = date.getUTCDate();
  const weekday = date.getUTCDay();
  if (day === 1) return { key: 'FIRST', ...REMINDERS.FIRST };
  if (day === 15) return { key: 'FIFTEENTH', ...REMINDERS.FIFTEENTH };
  if (weekday === 5) return { key: 'FRIDAY', ...REMINDERS.FRIDAY };
  if (weekday === 6) return { key: 'SATURDAY', ...REMINDERS.SATURDAY };
  if (weekday === 0) return { key: 'SUNDAY', ...REMINDERS.SUNDAY };
  return null;
}

// Só serviços de push dos browsers: o Worker nunca envia pedidos para outros endereços
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^([a-z0-9-]+\.)*notify\.windows\.com$/,
];

// O ID da app vira chave do Firebase: sem os caracteres que o Firebase proíbe
const USER_ID = /^[^.#$[\]/\s\u0000-\u001f\u007f]{1,128}$/;
const EXPO_TOKEN = /^Expo(nent)?PushToken\[[^\]]{1,200}\]$/;
const EXPO_PUSH_API = 'https://exp.host/--/api/v2/push/send';
// Chave de um pagamento no Firebase (criada com push())
const PAYMENT_ID = /^[A-Za-z0-9_-]{10,40}$/;
/** Tamanho máximo da foto do comprovativo (a app envia-a comprimida, ~150–300 KB). */
const MAX_RECEIPT_BYTES = 600 * 1024;
const RECEIPT_TTL_MS = 180 * 24 * 3600 * 1000;
/** Só se aceita a foto de um pagamento recente e ainda por validar. */
const PAYMENT_MAX_AGE_MS = 3 * 24 * 3600 * 1000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request, maxLength = 8192) {
  const declared = Number(request.headers.get('Content-Length'));
  if (declared > maxLength) throw new HttpError(413, 'pedido demasiado grande');
  const text = await request.text();
  if (text.length > maxLength) throw new HttpError(413, 'pedido demasiado grande');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'JSON inválido');
  }
}

function validSubscription(sub) {
  if (!sub || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1024) return null;
  let url;
  try {
    url = new URL(sub.endpoint);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !PUSH_HOSTS.some((host) => host.test(url.hostname))) return null;
  const { p256dh, auth } = sub.keys ?? {};
  try {
    if (b64urlToBytes(p256dh).length !== 65 || b64urlToBytes(auth).length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint: sub.endpoint, p256dh, auth };
}

const vapidOf = (env) => ({
  publicKey: env.VAPID_PUBLIC_KEY,
  privateJwk: env.VAPID_PRIVATE_JWK,
  subject: env.VAPID_SUBJECT,
});

/** Envia a várias subscrições; apaga as que o serviço de push diz que já não existem. */
async function deliver(env, rows, message, options, table = 'subscriptions') {
  const results = await Promise.allSettled(rows.map((row) => sendWebPush(row, message, vapidOf(env), options)));
  const gone = [];
  let sent = 0;
  results.forEach((result, i) => {
    if (result.status === 'fulfilled' && result.value < 300) sent++;
    else if (result.status === 'fulfilled' && (result.value === 404 || result.value === 410)) gone.push(rows[i].endpoint);
    else console.warn('push falhou', result.status === 'fulfilled' ? result.value : result.reason?.message);
  });
  if (gone.length) {
    await env.DB.batch(gone.map((endpoint) => env.DB.prepare(`DELETE FROM ${table} WHERE endpoint = ?`).bind(endpoint)));
  }
  return { sent, gone: gone.length, failed: rows.length - sent - gone.length };
}

// ── POST /subscribe ─────────────────────────────────────────────────────────
async function subscribe(request, env) {
  const { userId, subscription } = await readJson(request);
  const sub = validSubscription(subscription);
  if (typeof userId !== 'string' || !USER_ID.test(userId) || !sub) throw new HttpError(400, 'subscrição inválida');
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO subscriptions (endpoint, user_id, p256dh, auth, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at`
  )
    .bind(sub.endpoint, userId, sub.p256dh, sub.auth, now)
    .run();
  return json({ ok: true });
}

// ── POST /unsubscribe ───────────────────────────────────────────────────────
async function unsubscribe(request, env) {
  const { endpoint } = await readJson(request);
  if (typeof endpoint !== 'string' || endpoint.length > 1024) throw new HttpError(400, 'endpoint inválido');
  await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return json({ ok: true });
}

/**
 * Confirma que quem pede é administrador, com o próprio token de login do Firebase:
 * a Realtime Database valida o token e as regras só deixam cada conta ler `admins/<o seu uid>`.
 */
async function requireAdmin(request, env) {
  const token = /^Bearer\s+(\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new HttpError(401, 'sem sessão');
  let uid;
  try {
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(token.split('.')[1])));
    uid = claims.user_id ?? claims.sub;
  } catch {
    throw new HttpError(401, 'sessão inválida');
  }
  if (typeof uid !== 'string' || !USER_ID.test(uid)) throw new HttpError(401, 'sessão inválida');
  const url = `${env.FIREBASE_DB_URL}/admins/${encodeURIComponent(uid)}.json?auth=${encodeURIComponent(token)}`;
  const response = await fetch(url);
  if (response.status === 401 || response.status === 403) throw new HttpError(403, 'sem permissão');
  if (!response.ok) throw new HttpError(502, 'Firebase indisponível');
  if ((await response.json()) !== true) throw new HttpError(403, 'sem permissão');
  return uid;
}

// ── POST /notify (só administradores) ───────────────────────────────────────
async function notify(request, env) {
  await requireAdmin(request, env);
  const { userId, title, body, url = '/', expoToken } = await readJson(request);
  if (typeof userId !== 'string' || !USER_ID.test(userId)) throw new HttpError(400, 'utilizador inválido');
  if (typeof title !== 'string' || !title || title.length > 120) throw new HttpError(400, 'título inválido');
  if (typeof body !== 'string' || !body || body.length > 600) throw new HttpError(400, 'texto inválido');
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) throw new HttpError(400, 'endereço inválido');

  const { results: rows } = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth FROM subscriptions WHERE user_id = ? LIMIT 10'
  )
    .bind(userId)
    .all();
  const web = await deliver(env, rows, { title, body, url, tag: 'pagamento' }, { ttl: 7 * 24 * 3600, urgency: 'high' });

  let expo = false;
  if (typeof expoToken === 'string' && EXPO_TOKEN.test(expoToken)) {
    const response = await fetch(EXPO_PUSH_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        to: expoToken,
        title,
        body,
        data: { screen: 'Premium' },
        sound: 'confere_notification.wav',
        priority: 'high',
        channelId: 'push-messages',
      }),
    });
    const result = await response.json().catch(() => null);
    expo = response.ok && result?.data?.status === 'ok';
  }
  return json({ ok: true, web, expo });
}

// ── POST /payment: carregamento novo (com ou sem a foto do comprovativo) ──
/**
 * A app chama-o logo depois de registar o carregamento no Firebase. Só se aceita se o pagamento
 * existir, estiver por validar e for recente. Guarda a foto (a primeira enviada) e avisa os
 * administradores uma só vez por pagamento.
 */
async function paymentReceived(request, env) {
  const { userId, paymentId, image } = await readJson(request, Math.ceil((MAX_RECEIPT_BYTES * 4) / 3) + 4096);
  if (typeof userId !== 'string' || !USER_ID.test(userId)) throw new HttpError(400, 'utilizador inválido');
  if (typeof paymentId !== 'string' || !PAYMENT_ID.test(paymentId)) throw new HttpError(400, 'pagamento inválido');

  let bytes = null;
  if (image !== undefined && image !== null) {
    if (typeof image !== 'string') throw new HttpError(400, 'imagem inválida');
    try {
      bytes = Uint8Array.from(atob(image.replace(/^data:image\/jpeg;base64,/, '')), (c) => c.charCodeAt(0));
    } catch {
      throw new HttpError(400, 'imagem inválida');
    }
    // Só JPEG (começa por FF D8 FF)
    if (bytes.length < 100 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new HttpError(400, 'imagem inválida');
    if (bytes.length > MAX_RECEIPT_BYTES) throw new HttpError(413, 'imagem demasiado grande');
  }

  const response = await fetch(`${env.FIREBASE_DB_URL}/payments/${encodeURIComponent(userId)}/${encodeURIComponent(paymentId)}.json`);
  if (!response.ok) throw new HttpError(502, 'Firebase indisponível');
  const payment = await response.json();
  const now = Date.now();
  if (!payment || payment.status !== 'pending') throw new HttpError(404, 'pagamento não encontrado ou já validado');
  if (typeof payment.createdAt !== 'number' || now - payment.createdAt > PAYMENT_MAX_AGE_MS) throw new HttpError(410, 'pagamento antigo');

  let receipt = 'none';
  if (bytes) {
    const stored = await env.DB.prepare(
      'INSERT OR IGNORE INTO receipts (payment_id, user_id, image, size, created_at) VALUES (?1, ?2, ?3, ?4, ?5)'
    )
      .bind(paymentId, userId, bytes, bytes.length, now)
      .run();
    receipt = stored.meta?.changes ? 'stored' : 'exists';
  }

  // Aviso aos administradores: só da primeira vez
  const alert = await env.DB.prepare('INSERT OR IGNORE INTO payment_alerts (payment_id, created_at) VALUES (?1, ?2)')
    .bind(paymentId, now)
    .run();
  let admins = null;
  if (alert.meta?.changes) {
    const compras = Number.isInteger(payment.compras) ? payment.compras : null;
    const amount = Number(payment.amount) || 0;
    const value = `${String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} Kz`;
    const { results: rows } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM admin_subscriptions LIMIT 20').all();
    admins = await deliver(
      env,
      rows,
      {
        title: 'Novo pagamento',
        body: compras ? `${compras} compras (${value})${bytes ? '' : ' · sem foto'}` : `${value}${bytes ? '' : ' · sem foto'}`,
        url: '/admin/payments',
        tag: `pagamento-${paymentId}`,
      },
      { ttl: 3 * 24 * 3600, urgency: 'high' },
      'admin_subscriptions'
    );
  }
  return json({ ok: true, receipt, admins });
}

// ── GET /receipt?paymentId=… (só administradores) ───────────────────────────
async function readReceipt(request, env) {
  await requireAdmin(request, env);
  const paymentId = new URL(request.url).searchParams.get('paymentId') ?? '';
  if (!PAYMENT_ID.test(paymentId)) throw new HttpError(400, 'pagamento inválido');
  const row = await env.DB.prepare('SELECT user_id, image, created_at FROM receipts WHERE payment_id = ?').bind(paymentId).first();
  if (!row) return json({ ok: false, error: 'sem foto' }, 404);
  const bytes = new Uint8Array(row.image);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return json({ ok: true, userId: row.user_id, createdAt: row.created_at, image: `data:image/jpeg;base64,${btoa(binary)}` });
}

// ── POST /admin/subscribe, /admin/unsubscribe (só administradores) ─────────
async function adminSubscribe(request, env) {
  const uid = await requireAdmin(request, env);
  const sub = validSubscription((await readJson(request)).subscription);
  if (!sub) throw new HttpError(400, 'subscrição inválida');
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO admin_subscriptions (endpoint, uid, p256dh, auth, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?5)
     ON CONFLICT(endpoint) DO UPDATE SET
       uid = excluded.uid, p256dh = excluded.p256dh, auth = excluded.auth, updated_at = excluded.updated_at`
  )
    .bind(sub.endpoint, uid, sub.p256dh, sub.auth, now)
    .run();
  return json({ ok: true });
}

async function adminUnsubscribe(request, env) {
  await requireAdmin(request, env);
  const { endpoint } = await readJson(request);
  if (typeof endpoint !== 'string' || endpoint.length > 1024) throw new HttpError(400, 'endpoint inválido');
  await env.DB.prepare('DELETE FROM admin_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return json({ ok: true });
}

/** Apaga as fotos com mais de 180 dias e os registos de avisos antigos. */
export async function cleanup(env, now = Date.now()) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM receipts WHERE created_at < ?').bind(now - RECEIPT_TTL_MS),
    env.DB.prepare('DELETE FROM payment_alerts WHERE created_at < ?').bind(now - RECEIPT_TTL_MS),
  ]);
}

// ── Cron: lembretes de compras ─────────────────────────────────────────────
/**
 * Corre a cada minuto das 10:00 às 10:59 de Angola. Cada execução envia a um lote (o plano grátis
 * só deixa ~50 pedidos por execução) e marca-o, até todos terem recebido o lembrete de hoje.
 */
export async function sendReminders(env, now = Date.now()) {
  const angola = new Date(now + ANGOLA_OFFSET_MS);
  const reminder = reminderFor(angola);
  if (!reminder) return { reminder: null, sent: 0 };
  const today = angola.toISOString().slice(0, 10);
  const batch = Math.max(1, Math.min(Number(env.REMINDER_BATCH) || 40, 500));

  const { results: rows } = await env.DB.prepare(
    `SELECT endpoint, p256dh, auth FROM subscriptions
     WHERE last_reminder IS NULL OR last_reminder <> ? ORDER BY created_at LIMIT ?`
  )
    .bind(today, batch)
    .all();
  if (!rows.length) return { reminder: reminder.key, sent: 0 };

  // Marca antes de enviar: se a execução falhar a meio, ninguém recebe o mesmo lembrete duas vezes
  await env.DB.batch(
    rows.map((row) => env.DB.prepare('UPDATE subscriptions SET last_reminder = ? WHERE endpoint = ?').bind(today, row.endpoint))
  );
  const result = await deliver(env, rows, { title: reminder.title, body: reminder.body, url: '/', tag: 'lembrete' }, { ttl: 12 * 3600 });
  return { reminder: reminder.key, ...result };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const { pathname } = new URL(request.url);
    try {
      if (request.method === 'GET' && pathname === '/') return json({ ok: true, service: 'confere-push' });
      if (request.method === 'POST' && pathname === '/subscribe') return await subscribe(request, env);
      if (request.method === 'POST' && pathname === '/unsubscribe') return await unsubscribe(request, env);
      if (request.method === 'POST' && pathname === '/notify') return await notify(request, env);
      if (request.method === 'POST' && pathname === '/payment') return await paymentReceived(request, env);
      if (request.method === 'GET' && pathname === '/receipt') return await readReceipt(request, env);
      if (request.method === 'POST' && pathname === '/admin/subscribe') return await adminSubscribe(request, env);
      if (request.method === 'POST' && pathname === '/admin/unsubscribe') return await adminUnsubscribe(request, env);
      return json({ ok: false, error: 'não encontrado' }, 404);
    } catch (error) {
      if (error instanceof HttpError) return json({ ok: false, error: error.message }, error.status);
      console.error(error);
      return json({ ok: false, error: 'erro interno' }, 500);
    }
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(sendReminders(env).then((result) => console.log('lembretes', JSON.stringify(result))));
    // Limpeza uma vez por dia (o cron corre a cada minuto das 09:00 às 09:59 UTC)
    if (new Date(controller.scheduledTime ?? Date.now()).getUTCMinutes() === 0) ctx.waitUntil(cleanup(env));
  },
};
