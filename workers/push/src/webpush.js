/**
 * Web Push sem bibliotecas: só Web Crypto (existe no Cloudflare Workers e no Node 20+).
 *
 *  - Cifra da mensagem: RFC 8291 (aes128gcm), o único formato que todos os browsers aceitam.
 *  - Identificação do servidor: VAPID (RFC 8292), um JWT ES256 assinado com a chave privada.
 */

const enc = new TextEncoder();

export function b64urlToBytes(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function bytesToB64url(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** HKDF-SHA256 completo (extract + expand) com `length` bytes. */
async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

/**
 * Cifra `payload` para uma subscrição (RFC 8291). Devolve o corpo do pedido.
 * `fixed` só serve para os testes (chave e sal conhecidos).
 */
export async function encryptPayload(payload, p256dh, authSecret, fixed) {
  const uaPublic = b64urlToBytes(p256dh);
  const auth = b64urlToBytes(authSecret);
  if (uaPublic.length !== 65 || auth.length !== 16) throw new Error('subscrição com chaves inválidas');

  const asKeys = fixed?.keys ?? (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']));
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256));

  const keyInfo = concat(enc.encode('WebPush: info\0'), uaPublic, asPublic);
  const ikm = await hkdf(auth, ecdhSecret, keyInfo, 32);

  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  // Um só registo: a mensagem seguida do delimitador 0x02 ("último registo"), sem enchimento
  const plaintext = concat(typeof payload === 'string' ? enc.encode(payload) : payload, new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext));

  // Cabeçalho: sal (16) | tamanho do registo (4, 4096) | tamanho da chave (1) | chave pública (65)
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  header.set(asPublic, 21);
  return concat(header, ciphertext);
}

/** Chave privada VAPID (JWK) importada uma vez por instância do Worker. */
let cachedKey = null;
async function signingKey(privateJwk) {
  if (!cachedKey || cachedKey.jwk !== privateJwk) {
    const jwk = typeof privateJwk === 'string' ? JSON.parse(privateJwk) : privateJwk;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    cachedKey = { jwk: privateJwk, key };
  }
  return cachedKey.key;
}

/** Cabeçalho `Authorization` VAPID para o serviço de push do endpoint (válido 12 h). */
export async function vapidAuthorization(endpoint, { publicKey, privateJwk, subject }, now = Date.now()) {
  const header = bytesToB64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = bytesToB64url(
    enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }))
  );
  const unsigned = `${header}.${claims}`;
  // O Web Crypto já devolve a assinatura no formato do JWT (r || s, 64 bytes)
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(privateJwk), enc.encode(unsigned));
  return `vapid t=${unsigned}.${bytesToB64url(signature)}, k=${publicKey}`;
}

/**
 * Envia uma notificação. Devolve o estado HTTP do serviço de push:
 * 201/200 = entregue; 404/410 = subscrição já não existe (apagar); outros = falha temporária.
 */
export async function sendWebPush(subscription, message, vapid, { ttl = 24 * 3600, urgency = 'normal' } = {}) {
  const body = await encryptPayload(JSON.stringify(message), subscription.p256dh, subscription.auth);
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: urgency,
    },
    body,
  });
  return response.status;
}
