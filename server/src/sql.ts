/** Postgres через Neon SQL-over-HTTP: без драйверов и пулов, один запрос — один HTTP-вызов. */

export type Row = (string | null)[];

export interface Sql {
  query(query: string, params?: unknown[]): Promise<Row[]>;
}

export class NeonHttpSql implements Sql {
  private connectionString: string;
  private endpoint: string;
  private fetchImpl: typeof fetch;

  constructor(connectionString: string, fetchImpl: typeof fetch = fetch) {
    this.connectionString = connectionString;
    const host = new URL(connectionString).hostname;
    this.endpoint = `https://${host.replace(/^[^.]+\./, 'api.')}/sql`;
    this.fetchImpl = fetchImpl;
  }

  async query(query: string, params: unknown[] = []): Promise<Row[]> {
    const res = await this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers: {
        'Neon-Connection-String': this.connectionString,
        'Neon-Raw-Text-Output': 'true',
        'Neon-Array-Mode': 'true',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, params }),
    });
    const data = (await res.json().catch(() => ({}))) as { rows?: Row[]; message?: string; code?: string };
    if (!res.ok) {
      const error = new Error(`Postgres ${res.status}: ${data.message ?? 'ошибка'}`) as Error & { code?: string };
      error.code = data.code;
      throw error;
    }
    return data.rows ?? [];
  }
}

/** Схема создаётся при первом запросе — по одному оператору (SQL-over-HTTP не принимает пачку). */
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL UNIQUE,
    name text NOT NULL DEFAULT '',
    pass_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    last_used_at timestamptz NOT NULL DEFAULT now(),
    agent text NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS auth_failures (
    email text NOT NULL,
    at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS auth_failures_email ON auth_failures (email, at)`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    email text NOT NULL,
    code_hash text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    used boolean NOT NULL DEFAULT false
  )`,
  `CREATE INDEX IF NOT EXISTS password_resets_email ON password_resets (email, created_at DESC)`,
  `CREATE SEQUENCE IF NOT EXISTS kv_seq`,
  `CREATE TABLE IF NOT EXISTS kv (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key text NOT NULL,
    value jsonb,
    updated_at bigint NOT NULL,
    deleted boolean NOT NULL DEFAULT false,
    seq bigint NOT NULL,
    PRIMARY KEY (user_id, key)
  )`,
  `CREATE INDEX IF NOT EXISTS kv_user_seq ON kv (user_id, seq)`,
  // номера изменений по пользователю (раньше — общая последовательность): продолжаем с его максимума
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS kv_seq bigint`,
  `UPDATE users u SET kv_seq = coalesce((SELECT max(seq) FROM kv WHERE kv.user_id = u.id), 0) WHERE kv_seq IS NULL`,
  `ALTER TABLE users ALTER COLUMN kv_seq SET DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    secret_hash text NOT NULL,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    endpoint text NOT NULL UNIQUE,
    p256dh text NOT NULL,
    auth text NOT NULL,
    platform text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    last_seen timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS push_queue (
    device_id uuid NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    item_id text NOT NULL,
    fire_at timestamptz NOT NULL,
    payload jsonb NOT NULL,
    sent_at timestamptz,
    PRIMARY KEY (device_id, item_id)
  )`,
  `CREATE INDEX IF NOT EXISTS push_queue_due ON push_queue (fire_at) WHERE sent_at IS NULL`,
  `CREATE TABLE IF NOT EXISTS snapshots (
    id bigserial PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    reason text NOT NULL DEFAULT 'auto',
    keys integer NOT NULL DEFAULT 0,
    bytes integer NOT NULL DEFAULT 0,
    data jsonb NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS snapshots_user ON snapshots (user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS feedback (
    id bigserial PRIMARY KEY,
    user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    email text NOT NULL DEFAULT '',
    kind text NOT NULL,
    text text NOT NULL,
    meta text NOT NULL DEFAULT '',
    image text,
    status text NOT NULL DEFAULT 'new',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS feedback_user ON feedback (user_id, created_at DESC)`,
  // ответ владельца (виден пользователю в «Мои обращения») и разбор обращения (виден только владельцу)
  `ALTER TABLE feedback ADD COLUMN IF NOT EXISTS reply text`,
  `ALTER TABLE feedback ADD COLUMN IF NOT EXISTS replied_at timestamptz`,
  `ALTER TABLE feedback ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT ''`,
  `ALTER TABLE feedback ADD COLUMN IF NOT EXISTS updated_at timestamptz`,
  // сведения для диагностики (последние ошибки, синхронизация) — только если пользователь согласился
  `ALTER TABLE feedback ADD COLUMN IF NOT EXISTS diag text`,
  // переписка в обращении: уточнения пользователя, ответы поддержки и автоответ ИИ
  `CREATE TABLE IF NOT EXISTS feedback_messages (
    id bigserial PRIMARY KEY,
    feedback_id bigint NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
    author text NOT NULL,
    text text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS feedback_messages_fb ON feedback_messages (feedback_id, id)`,
  // отчёты об ошибках приложения: одна строка на ошибку (отпечаток) в каждой версии
  `CREATE TABLE IF NOT EXISTS client_errors (
    id bigserial PRIMARY KEY,
    fingerprint text NOT NULL,
    version text NOT NULL,
    message text NOT NULL,
    stack text NOT NULL DEFAULT '',
    platform text NOT NULL DEFAULT '',
    view text NOT NULL DEFAULT '',
    count integer NOT NULL DEFAULT 1,
    first_at timestamptz NOT NULL DEFAULT now(),
    last_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL DEFAULT 'new',
    note text NOT NULL DEFAULT '',
    UNIQUE (fingerprint, version)
  )`,
  `CREATE INDEX IF NOT EXISTS client_errors_last ON client_errors (last_at DESC)`,
  `CREATE TABLE IF NOT EXISTS ai_usage (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day date NOT NULL,
    count integer NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
  )`,
  // счётчики для ограничений частоты (по IP, общий бюджет писем)
  `CREATE TABLE IF NOT EXISTS rate_hits (
    bucket text NOT NULL,
    key text NOT NULL,
    at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS rate_hits_key ON rate_hits (bucket, key, at)`,
  `CREATE INDEX IF NOT EXISTS devices_user ON devices (user_id, last_seen DESC)`,
  // ссылки на карты: владелец даёт другим смотреть или править свою карту (как в Canva)
  `CREATE TABLE IF NOT EXISTS map_shares (
    token text PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    doc_id text NOT NULL,
    role text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS map_shares_owner ON map_shares (owner_id, doc_id)`,
  // кто открывал карту по ссылке — у них она в «Моих картах» с подписью владельца
  `CREATE TABLE IF NOT EXISTS map_share_members (
    token text NOT NULL REFERENCES map_shares(token) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at timestamptz NOT NULL DEFAULT now(),
    opened_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (token, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS map_share_members_user ON map_share_members (user_id)`,
  `CREATE TABLE IF NOT EXISTS meta (
    key text PRIMARY KEY,
    value jsonb NOT NULL
  )`,
  // вход через Google и Apple: чей это аккаунт у провайдера (sub) → наш пользователь
  `CREATE TABLE IF NOT EXISTS user_logins (
    provider text NOT NULL,
    subject text NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    email text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, subject)
  )`,
  `CREATE INDEX IF NOT EXISTS user_logins_user ON user_logins (user_id)`,
  // одноразовый код после входа у провайдера: приложение меняет его на сессию (в адресе — не сам токен сессии)
  `CREATE TABLE IF NOT EXISTS sso_codes (
    code_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // общее: списки задач и семейный бюджет на несколько человек (spaces.ts)
  `CREATE TABLE IF NOT EXISTS spaces (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind text NOT NULL,
    seq bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS spaces_owner ON spaces (owner_id)`,
  // вышедший остаётся строкой с left_at: его имя нужно у сделанных задач и трат
  `CREATE TABLE IF NOT EXISTS space_members (
    space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at timestamptz NOT NULL DEFAULT now(),
    left_at timestamptz,
    PRIMARY KEY (space_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS space_members_user ON space_members (user_id)`,
  `CREATE TABLE IF NOT EXISTS space_invites (
    token text PRIMARY KEY,
    space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    created_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS space_invites_space ON space_invites (space_id)`,
  // base — версия, от которой сделана правка: запись принимается, только если она последняя
  `CREATE TABLE IF NOT EXISTS space_items (
    space_id uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    id text NOT NULL,
    value jsonb,
    updated_at bigint NOT NULL,
    deleted boolean NOT NULL DEFAULT false,
    seq bigint NOT NULL,
    base bigint NOT NULL DEFAULT 0,
    author uuid,
    editor uuid,
    PRIMARY KEY (space_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS space_items_seq ON space_items (space_id, seq)`,
];

export async function ensureSchema(sql: Sql) {
  for (const statement of SCHEMA) await sql.query(statement);
}
