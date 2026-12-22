/**
 * confere-push — notificações da versão web (PWA) do Confere, no Cloudflare Workers.
 *
 * O browser não agenda notificações sozinho; por isso este Worker:
 *  - guarda as subscrições Web Push dos telemóveis (POST /subscribe, /unsubscribe), na base D1;
 *  - envia os lembretes de compras (os mesmos da app nativa) pelo Cron Trigger, às 10:00 de Angola;
 *  - envia o aviso de pagamento aprovado/recusado quando um administrador o pede (POST /notify),
 *    tanto por Web Push como pela Expo (app nativa) — o browser do painel não pode falar com a Expo.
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

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

async function readJson(request) {
  const text = await request.text();
  if (text.length > 8192) throw new HttpError(413, 'pedido demasiado grande');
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
async function deliver(env, rows, message, options) {
  const results = await Promise.allSettled(rows.map((row) => sendWebPush(row, message, vapidOf(env), options)));
  const gone = [];
  let sent = 0;
  results.forEach((result, i) => {
    if (result.status === 'fulfilled' && result.value < 300) sent++;
    else if (result.status === 'fulfilled' && (result.value === 404 || result.value === 410)) gone.push(rows[i].endpoint);
    else console.warn('push falhou', result.status === 'fulfilled' ? result.value : result.reason?.message);
  });
  if (gone.length) {
    await env.DB.batch(gone.map((endpoint) => env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ?').bind(endpoint)));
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
      return json({ ok: false, error: 'não encontrado' }, 404);
    } catch (error) {
      if (error instanceof HttpError) return json({ ok: false, error: error.message }, error.status);
      console.error(error);
      return json({ ok: false, error: 'erro interno' }, 500);
    }
  },

  async scheduled(controller, env, ctx) {
    ctx.waitUntil(sendReminders(env).then((result) => console.log('lembretes', JSON.stringify(result))));
  },
};
