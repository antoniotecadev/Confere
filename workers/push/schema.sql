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
