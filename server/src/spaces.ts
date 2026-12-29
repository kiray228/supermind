/**
 * Общее: списки задач и семейный бюджет, которые ведут несколько человек.
 *
 * Пространство (space) — набор записей с общими номерами изменений: участник говорит, какой номер видел,
 * и получает всё новее. Запись меняется только от последней версии (baseSeq): иначе клиент заберёт свежую,
 * сольёт и повторит — чужая правка не пропадает. Сами задачи и траты сервер не разбирает: это дело приложения.
 *
 * Попасть в пространство можно только по ссылке-приглашению владельца и только с аккаунтом.
 */
import { randomBytes } from 'node:crypto';
import { body, HttpError, json, str } from './http.ts';
import type { Sql } from './sql.ts';

type User = { id: string; email: string; name: string };

export interface SpacesDeps {
  sql: Sql;
  now: () => number;
  userOf: (request: Request) => Promise<User>;
  limitIp: (request: Request, bucket: string, limit: number, windowSec: number, message: string) => Promise<void>;
}

const KINDS = new Set(['list', 'budget']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** описание пространства: название, значок, цвет, разделы списка, валюта бюджета */
export const META = '@meta';
export const MAX_SPACES = 30;
export const MAX_PEOPLE = 20;
const MAX_ITEMS = 5000;
const MAX_ITEM = 64 * 1024;
const MAX_SPACE_BYTES = 8 * 1024 * 1024;
/** записей за один ответ на все пространства */
const PULL_LIMIT = 1000;
const PUSH_LIMIT = 300;
/** закрытые пространства хранятся, пока участники не заберут последние изменения */
const KEEP_CLOSED_DAYS = 30;

const yes = (v: string | null | undefined) => v === 't' || v === 'true';
const nameOf = (name: string | null, email: string | null) => name || (email ?? '').split('@')[0];

interface PushItem {
  id: string;
  value: string | null;
  updatedAt: number;
  deleted: boolean;
  base: number;
  /** больше MAX_ITEM: не пишем, но остальная пачка из-за неё не пропадает */
  big: boolean;
}

export function createSpaces({ sql, now, userOf, limitIp }: SpacesDeps) {
  /** Пространство, в котором пользователь состоит сейчас; чужое и закрытое — «не найдено» */
  async function mine(userId: string, id: string) {
    if (!UUID.test(id)) throw new HttpError(404, 'Не найдено');
    const rows = await sql.query(
      `SELECT s.owner_id, s.kind FROM spaces s JOIN space_members m ON m.space_id = s.id AND m.user_id = $2 AND m.left_at IS NULL
       WHERE s.id = $1 AND s.closed_at IS NULL`,
      [id, userId],
    );
    if (!rows[0]) throw new HttpError(404, 'Общий доступ закрыт или вас в нём нет');
    return { owner: rows[0][0] === userId, kind: rows[0][1] as string };
  }

  async function ownedOnly(userId: string, id: string) {
    const s = await mine(userId, id);
    if (!s.owner) throw new HttpError(403, 'Это может только тот, кто открыл общий доступ');
    return s;
  }

  async function countOf(userId: string): Promise<number> {
    const rows = await sql.query(
      `SELECT count(*) FROM space_members m JOIN spaces s ON s.id = m.space_id AND s.closed_at IS NULL WHERE m.user_id = $1 AND m.left_at IS NULL`,
      [userId],
    );
    return Number(rows[0]?.[0] ?? 0);
  }

  function metaJson(v: unknown): string {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Неверный запрос');
    const s = JSON.stringify(v);
    if (Buffer.byteLength(s) > MAX_ITEM) throw new HttpError(413, 'Слишком большое описание');
    return s;
  }

  /** Открыть общий доступ. id выбирает приложение: повтор после обрыва связи не создаёт второе пространство */
  async function create(request: Request) {
    const user = await userOf(request);
    const b = await body<{ id?: string; kind?: string; meta?: unknown }>(request);
    const id = str(b.id).toLowerCase();
    const kind = str(b.kind);
    if (!UUID.test(id) || !KINDS.has(kind)) throw new HttpError(400, 'Неверный запрос');
    const meta = metaJson(b.meta);
    const have = await sql.query(`SELECT owner_id, closed_at FROM spaces WHERE id = $1`, [id]);
    if (have[0]) {
      if (have[0][0] !== user.id || have[0][1]) throw new HttpError(409, 'Такой общий доступ уже был — попробуйте ещё раз');
      return json({ id, kind });
    }
    if ((await countOf(user.id)) >= MAX_SPACES) throw new HttpError(429, 'Слишком много общих списков');
    // одним запросом: пространство без владельца в участниках или без описания не появится
    await sql.query(
      `WITH s AS (INSERT INTO spaces (id, owner_id, kind, seq) VALUES ($1, $2, $3, 1) ON CONFLICT (id) DO NOTHING RETURNING id),
            m AS (INSERT INTO space_members (space_id, user_id) SELECT id, $2 FROM s)
       INSERT INTO space_items (space_id, id, value, updated_at, deleted, seq, base, author, editor)
       SELECT id, '${META}', $4::jsonb, $5, false, 1, 0, $2, $2 FROM s`,
      [id, user.id, kind, meta, now()],
    );
    return json({ id, kind }, 201);
  }

  function clean(list: unknown): Map<string, PushItem[]> {
    const by = new Map<string, Map<string, PushItem>>();
    for (const raw of (Array.isArray(list) ? list : []).slice(0, PUSH_LIMIT) as Record<string, unknown>[]) {
      if (!raw || typeof raw !== 'object') continue;
      const space = str(raw.space);
      const id = str(raw.id);
      if (!UUID.test(space) || !id || id.length > 120) continue;
      const deleted = raw.deleted === true;
      if (!deleted && (!raw.value || typeof raw.value !== 'object' || Array.isArray(raw.value))) continue;
      const value = deleted ? null : JSON.stringify(raw.value);
      const big = !!value && Buffer.byteLength(value) > MAX_ITEM;
      // описание удалить нельзя: без него участники не узнают, что это за список
      if (id === META && deleted) continue;
      const m = by.get(space) ?? new Map<string, PushItem>();
      m.set(id, { id, value, updatedAt: Math.round(Number(raw.updatedAt) || now()), deleted, base: Math.max(0, Math.round(Number(raw.baseSeq)) || 0), big });
      by.set(space, m);
    }
    return new Map([...by].map(([k, v]) => [k, [...v.values()]]));
  }

  /** Записать пачку в одно пространство: номера изменений — под блокировкой его строки, строго по порядку */
  async function write(userId: string, space: string, all: PushItem[]) {
    const items = all.filter((i) => !i.big);
    const refused = all.filter((i) => i.big).map((i) => ({ id: i.id, ok: false, big: true }));
    if (!items.length) return refused;
    const size = await sql.query(
      `SELECT count(*) FILTER (WHERE NOT deleted), coalesce(sum(octet_length(value::text)), 0),
              coalesce(sum(octet_length(value::text)) FILTER (WHERE id = ANY($2::text[])), 0),
              count(*) FILTER (WHERE NOT deleted AND id = ANY($2::text[]))
       FROM space_items WHERE space_id = $1`,
      [space, items.map((i) => i.id)],
    );
    const [count, bytes, oldBytes, oldCount] = (size[0] ?? []).map((v) => Number(v ?? 0));
    const live = items.filter((i) => !i.deleted);
    const incoming = live.reduce((n, i) => n + Buffer.byteLength(i.value ?? ''), 0);
    if (live.length && (count - oldCount + live.length > MAX_ITEMS || bytes - oldBytes + incoming > MAX_SPACE_BYTES))
      return [...refused, ...items.map((i) => ({ id: i.id, ok: false, full: true }))];
    const rows = await sql.query(
      `WITH s AS (
         UPDATE spaces SET seq = seq + $4 WHERE id = $1 AND closed_at IS NULL
           AND EXISTS (SELECT 1 FROM space_members m WHERE m.space_id = $1 AND m.user_id = $2 AND m.left_at IS NULL)
         RETURNING seq
       ), i AS (
         SELECT * FROM jsonb_to_recordset($3::jsonb) AS x(n int, id text, value jsonb, at bigint, deleted boolean, base bigint)
       )
       INSERT INTO space_items (space_id, id, value, updated_at, deleted, seq, base, author, editor)
       SELECT $1, i.id, i.value, i.at, i.deleted, s.seq - $4 + i.n, i.base, $2, $2 FROM s, i
       ON CONFLICT (space_id, id) DO UPDATE
         SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at, deleted = EXCLUDED.deleted,
             seq = EXCLUDED.seq, base = EXCLUDED.base, editor = EXCLUDED.editor
         WHERE space_items.seq = EXCLUDED.base
       RETURNING id, seq`,
      [
        space,
        userId,
        `[${items.map((i, n) => `{"n":${n + 1},"id":${JSON.stringify(i.id)},"value":${i.value ?? 'null'},"at":${i.updatedAt},"deleted":${i.deleted},"base":${i.base}}`).join(',')}]`,
        items.length,
      ],
    );
    const ok = new Map(rows.map((r) => [r[0] as string, Number(r[1])]));
    return [...refused, ...items.map((i) => (ok.has(i.id) ? { id: i.id, ok: true, seq: ok.get(i.id) } : { id: i.id, ok: false }))];
  }

  /** Обмен одним запросом: свои изменения — на сервер, чужие — обратно; заодно участники и закрытые доступы */
  async function sync(request: Request) {
    const user = await userOf(request);
    const b = await body<{ known?: Record<string, unknown>; push?: unknown }>(request);
    const known = new Map(
      Object.entries(b.known && typeof b.known === 'object' ? b.known : {})
        .filter(([id]) => UUID.test(id))
        .slice(0, 200)
        .map(([id, seq]) => [id, Math.max(0, Number(seq) || 0)] as const),
    );
    const push = clean(b.push);
    const active = async () =>
      sql.query(
        `SELECT s.id, s.kind, s.owner_id, s.seq FROM spaces s JOIN space_members m ON m.space_id = s.id
         WHERE m.user_id = $1 AND m.left_at IS NULL AND s.closed_at IS NULL ORDER BY s.created_at`,
        [user.id],
      );
    let rows = await active();
    const results: Record<string, unknown[]> = {};
    let wrote = false;
    for (const [space, items] of push) {
      if (!rows.some((r) => r[0] === space)) continue;
      results[space] = await write(user.id, space, items);
      wrote = true;
    }
    if (wrote) rows = await active();
    const ids = rows.map((r) => r[0] as string);

    const people = new Map<string, { id: string; name: string; owner?: true; left?: true }[]>();
    const items = new Map<string, unknown[]>();
    let more = false;
    if (ids.length) {
      const members = await sql.query(
        `SELECT m.space_id, m.user_id, u.name, u.email, m.left_at IS NOT NULL FROM space_members m JOIN users u ON u.id = m.user_id
         WHERE m.space_id = ANY($1::uuid[]) ORDER BY m.joined_at, m.user_id`,
        [ids],
      );
      for (const [space, id, name, email, left] of members) {
        const owner = rows.find((r) => r[0] === space)?.[2] === id;
        const list = people.get(space as string) ?? [];
        list.push({ id: id as string, name: nameOf(name, email), ...(owner ? { owner: true as const } : {}), ...(yes(left) ? { left: true as const } : {}) });
        people.set(space as string, list);
      }
      const news = rows.filter((r) => Number(r[3]) > (known.get(r[0] as string) ?? 0));
      if (news.length) {
        const fresh = await sql.query(
          `SELECT i.space_id, i.id, i.value, i.updated_at, i.deleted, i.seq, i.author, i.editor
           FROM space_items i JOIN jsonb_to_recordset($1::jsonb) AS k(id uuid, seq bigint) ON k.id = i.space_id AND i.seq > k.seq
           ORDER BY i.space_id, i.seq LIMIT ${PULL_LIMIT + 1}`,
          [JSON.stringify(news.map((r) => ({ id: r[0], seq: known.get(r[0] as string) ?? 0 })))],
        );
        more = fresh.length > PULL_LIMIT;
        for (const [space, id, value, at, deleted, seq, author, editor] of fresh.slice(0, PULL_LIMIT)) {
          const list = items.get(space as string) ?? [];
          list.push({
            id,
            value: value == null ? null : JSON.parse(value),
            updatedAt: Number(at),
            ...(yes(deleted) ? { deleted: true } : {}),
            seq: Number(seq),
            author,
            editor,
          });
          items.set(space as string, list);
        }
      }
    }

    // чего у пользователя больше нет: закрыто владельцем или его убрали — приложение оставит личную копию
    const lost = [...known.keys()].filter((id) => !ids.includes(id));
    const gone: Record<string, 'closed' | 'removed'> = {};
    if (lost.length) {
      const why = await sql.query(`SELECT id FROM spaces WHERE id = ANY($1::uuid[]) AND closed_at IS NULL`, [lost]);
      for (const id of lost) gone[id] = why.some((r) => r[0] === id) ? 'removed' : 'closed';
    }
    return json({
      me: user.id,
      spaces: rows.map(([id, kind, ownerId, seq]) => {
        const list = (items.get(id as string) ?? []) as { seq: number }[];
        const have = known.get(id as string) ?? 0;
        // при неполном ответе — номер последней отданной записи: остальное придёт следующим запросом
        const upTo = more ? (list.length ? list[list.length - 1].seq : have) : Number(seq);
        return { id, kind, owner: ownerId === user.id, seq: upTo, people: people.get(id as string) ?? [], items: list };
      }),
      results,
      gone,
      more,
    });
  }

  /** Ссылка-приглашение: действующая — одна; отключить — DELETE, тогда следующая будет другой */
  async function invite(request: Request, id: string) {
    const user = await userOf(request);
    await ownedOnly(user.id, id);
    if (request.method === 'DELETE') {
      await sql.query(`UPDATE space_invites SET revoked_at = now() WHERE space_id = $1 AND revoked_at IS NULL`, [id]);
      return json({ ok: true });
    }
    const have = await sql.query(`SELECT token FROM space_invites WHERE space_id = $1 AND revoked_at IS NULL ORDER BY created_at LIMIT 1`, [id]);
    if (have[0]) return json({ token: have[0][0] });
    const token = randomBytes(16).toString('base64url');
    await sql.query(`INSERT INTO space_invites (token, space_id, created_by) VALUES ($1, $2, $3)`, [token, id, user.id]);
    return json({ token });
  }

  async function invited(token: string) {
    const rows = await sql.query(
      `SELECT s.id, s.kind, s.owner_id, u.name, u.email, i.value,
              (SELECT count(*) FROM space_members m WHERE m.space_id = s.id AND m.left_at IS NULL)
       FROM space_invites v JOIN spaces s ON s.id = v.space_id AND s.closed_at IS NULL
       JOIN users u ON u.id = s.owner_id
       LEFT JOIN space_items i ON i.space_id = s.id AND i.id = '${META}'
       WHERE v.token = $1 AND v.revoked_at IS NULL`,
      [token],
    );
    if (!rows[0]) throw new HttpError(404, 'Приглашение больше не действует — попросите прислать новую ссылку');
    const [id, kind, ownerId, name, email, meta, count] = rows[0];
    const m = (meta ? JSON.parse(meta) : {}) as Record<string, unknown>;
    return { id: id as string, kind: kind as string, ownerId: ownerId as string, owner: nameOf(name, email), name: str(m.name), emoji: str(m.emoji), color: str(m.color), people: Number(count) };
  }

  /** Кто и куда приглашает — видно до входа: человек решает, регистрироваться ли */
  async function preview(request: Request, token: string) {
    await limitIp(request, 'invite', 120, 3600, 'Слишком много запросов — попробуйте позже');
    const s = await invited(token);
    return json({ kind: s.kind, name: s.name, emoji: s.emoji, color: s.color, owner: s.owner, people: s.people });
  }

  async function join(request: Request, token: string) {
    const user = await userOf(request);
    const s = await invited(token);
    const was = await sql.query(`SELECT left_at IS NULL FROM space_members WHERE space_id = $1 AND user_id = $2`, [s.id, user.id]);
    const inside = !!was[0] && yes(was[0][0]);
    if (!inside) {
      if (s.people >= MAX_PEOPLE) throw new HttpError(403, `Здесь уже ${MAX_PEOPLE} человек — больше нельзя`);
      if ((await countOf(user.id)) >= MAX_SPACES) throw new HttpError(429, 'Слишком много общих списков');
      await sql.query(
        `INSERT INTO space_members (space_id, user_id) VALUES ($1, $2)
         ON CONFLICT (space_id, user_id) DO UPDATE SET left_at = NULL, joined_at = now()`,
        [s.id, user.id],
      );
    }
    return json({ id: s.id, kind: s.kind, own: s.ownerId === user.id, already: inside, name: s.name, owner: s.owner });
  }

  /** Выйти самому (me) или убрать человека (владелец). После «убрать» старая ссылка не действует: иначе он вернётся по ней */
  async function leave(request: Request, id: string, who: string) {
    const user = await userOf(request);
    if (who === 'me' || who === user.id) {
      const s = await mine(user.id, id).catch((e: unknown) => {
        // повтор после обрыва связи: уже вышел — это и было нужно
        if (e instanceof HttpError && e.status === 404) return null;
        throw e;
      });
      if (s?.owner) throw new HttpError(400, 'Вы открыли этот доступ — его можно закрыть для всех');
      await sql.query(`UPDATE space_members SET left_at = now() WHERE space_id = $1 AND user_id = $2 AND left_at IS NULL`, [id, user.id]);
      return json({ ok: true });
    }
    await ownedOnly(user.id, id);
    if (!UUID.test(who)) throw new HttpError(404, 'Не найдено');
    await sql.query(`UPDATE space_invites SET revoked_at = now() WHERE space_id = $1 AND revoked_at IS NULL`, [id]);
    await sql.query(`UPDATE space_members SET left_at = now() WHERE space_id = $1 AND user_id = $2 AND left_at IS NULL`, [id, who]);
    return json({ ok: true });
  }

  /** Закрыть для всех: у каждого остаётся своя копия (её хранит приложение) */
  async function close(request: Request, id: string) {
    const user = await userOf(request);
    if (!UUID.test(id)) throw new HttpError(404, 'Не найдено');
    const rows = await sql.query(`SELECT closed_at IS NOT NULL FROM spaces WHERE id = $1 AND owner_id = $2`, [id, user.id]);
    if (rows[0] && yes(rows[0][0])) return json({ ok: true });
    await ownedOnly(user.id, id);
    await sql.query(`UPDATE spaces SET closed_at = now() WHERE id = $1`, [id]);
    await sql.query(`UPDATE space_invites SET revoked_at = now() WHERE space_id = $1 AND revoked_at IS NULL`, [id]);
    await sql.query(`DELETE FROM spaces WHERE closed_at < now() - make_interval(days => $1)`, [KEEP_CLOSED_DAYS]);
    return json({ ok: true });
  }

  return {
    /** Удаление аккаунта: общее переходит к тому, кто присоединился раньше других; пустое удалится вместе с аккаунтом */
    async handOver(userId: string) {
      await sql.query(
        `UPDATE spaces s SET owner_id = m.user_id
         FROM (SELECT DISTINCT ON (space_id) space_id, user_id FROM space_members WHERE left_at IS NULL AND user_id <> $1 ORDER BY space_id, joined_at) m
         WHERE m.space_id = s.id AND s.owner_id = $1 AND s.closed_at IS NULL`,
        [userId],
      );
    },
    /** Ответ на запрос к общему или null — путь не отсюда */
    async route(request: Request, path: string): Promise<Response | null> {
      const m = request.method;
      if (m === 'POST' && path === '/spaces') return create(request);
      if (m === 'POST' && path === '/spaces/sync') return sync(request);
      const inv = /^\/invites\/([A-Za-z0-9_-]{10,64})(\/join)?$/.exec(path);
      if (inv && m === 'GET' && !inv[2]) return preview(request, inv[1]);
      if (inv && m === 'POST' && inv[2]) return join(request, inv[1]);
      const s = /^\/spaces\/([0-9a-f-]{36})(?:\/(invite|members)(?:\/([0-9a-z-]{2,36}))?)?$/.exec(path);
      if (!s) return null;
      const [, id, part, who] = s;
      if (!part && m === 'DELETE') return close(request, id);
      if (part === 'invite' && !who && (m === 'POST' || m === 'DELETE')) return invite(request, id);
      if (part === 'members' && who && m === 'DELETE') return leave(request, id, who);
      return null;
    },
  };
}
