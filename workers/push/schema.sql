-- Subscrições Web Push dos telemóveis (uma por browser/app instalada)
CREATE TABLE IF NOT EXISTS subscriptions (
  endpoint      TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL,
  p256dh        TEXT NOT NULL,
  auth          TEXT NOT NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  -- Data (Angola, AAAA-MM-DD) do último lembrete enviado
  last_reminder TEXT
);
CREATE INDEX IF NOT EXISTS subscriptions_user ON subscriptions (user_id);
CREATE INDEX IF NOT EXISTS subscriptions_reminder ON subscriptions (last_reminder);

-- Administradores que recebem o aviso "Novo pagamento" (separados dos utilizadores: o mesmo
-- telemóvel pode ser das duas coisas)
CREATE TABLE IF NOT EXISTS admin_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  uid        TEXT NOT NULL,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Fotos dos comprovativos dos carregamentos (JPEG comprimido), apagadas ao fim de 180 dias
CREATE TABLE IF NOT EXISTS receipts (
  payment_id TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  image      BLOB NOT NULL,
  size       INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS receipts_created ON receipts (created_at);

-- Pagamentos já avisados aos administradores (o aviso sai uma só vez)
CREATE TABLE IF NOT EXISTS payment_alerts (
  payment_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
