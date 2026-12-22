# confere-push

Notificações da versão web (PWA) do Confere, num Cloudflare Worker (plano grátis).

- **Lembretes de compras.** São os mesmos da app nativa: sexta, sábado, domingo e os dias 1 e 15, às 10:00 de Angola. O Cron Trigger corre a cada minuto das 10:00 às 10:59 e envia em lotes de 40.
- **Avisos de pagamento aprovado ou recusado.** O painel admin chama `POST /notify` com o token de login do Firebase. O Worker confirma em `admins/<uid>` que a conta é de administrador e envia a notificação por Web Push e pela Expo (app nativa).
- **Sem dependências.** A cifra (RFC 8291) e o VAPID (RFC 8292) usam só Web Crypto, em [src/webpush.js](src/webpush.js).

## Instalar (uma vez)

```sh
cd workers/push
npx wrangler login                       # entra com a conta Cloudflare
npx wrangler d1 create confere-push      # copia o database_id para o wrangler.toml
npx wrangler d1 execute confere-push --remote --file schema.sql
npx wrangler secret put VAPID_PRIVATE_JWK   # cola a chave privada (JWK); nunca vai para o git
npx wrangler deploy
```

Depois, põe o endereço que o `deploy` mostrar (`https://confere-push.<conta>.workers.dev`) em `PUSH_SERVER_URL`, no ficheiro [constants/push.ts](../../constants/push.ts), e publica a app.

## Chaves VAPID

- **Pública:** está em `wrangler.toml` e em `constants/push.ts`, e tem de ser igual nos dois.
- **Privada:** só existe como segredo na Cloudflare.

Se a privada se perder, gera um par novo e muda a pública nos dois sítios. As subscrições antigas deixam de servir: a app cria uma nova quando a pessoa a abre, e o Worker apaga as antigas quando o serviço de push responder 410.

## Pedidos

| Pedido | Quem | O que faz |
|---|---|---|
| `POST /subscribe` `{userId, subscription}` | app (web) | guarda ou atualiza a subscrição; só aceita endpoints de serviços de push (Google, Mozilla, Apple, Microsoft) |
| `POST /unsubscribe` `{endpoint}` | app (web) | apaga a subscrição |
| `POST /notify` `{userId, title, body, url, expoToken?}` | painel admin (`Authorization: Bearer <token Firebase>`) | envia a esse utilizador |
