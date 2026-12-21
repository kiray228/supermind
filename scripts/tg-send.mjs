#!/usr/bin/env node
/**
 * Прислать владельцу SuperMind в Telegram (бот поддержки) текст, видео, картинки, отчёты и любые файлы.
 * Для сессий Claude: готовые ролики, отчёты, сборки — сразу владельцу в бот.
 *
 *   node scripts/tg-send.mjs text "Готово: шесть роликов"         — сообщение (длинное — частями по 4000)
 *   node scripts/tg-send.mjs text --file отчёт.md                  — сообщение из файла
 *   node scripts/tg-send.mjs send <файл> [<файл> …] [--caption "…" | --caption-file подпись.md]
 *        видео (.mp4 .mov .m4v .webm) → как видео с плеером; картинки до 10 МБ → как фото;
 *        остальное → документом. 2–10 фото/видео общим весом до 50 МБ → одним альбомом.
 *        --doc       всё документом (без пережатия Telegram, оригинальное качество)
 *        --thumb x.jpg  обложка видео · --silent  без звука уведомления · --html  подпись в HTML-разметке
 *   node scripts/tg-send.mjs check                                 — проверить бота и чат (токен не печатается)
 *
 * Лимит Bot API — 50 МБ на файл. Видео тяжелее пережимается ffmpeg (если он есть) под 48 МБ, остальное — ошибка.
 * Подпись длиннее 1024 знаков уходит отдельным сообщением следом.
 *
 * Токен и чат: переменные SUPERMIND_TG_TOKEN и SUPERMIND_TG_CHAT, иначе файл server/.env.telegram основной копии
 * репозитория (TELEGRAM_BOT_TOKEN=…, TELEGRAM_CHAT_ID=…; git его не видит, создаёт server/set-telegram-bot.ps1).
 * Скрипт работает и из рабочей копии в .claude/worktrees — файл ищется в основной копии.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, openAsBlob, readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const MB = 1024 * 1024;
const LIMIT = 50 * MB;
const PHOTO_LIMIT = 10 * MB;
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const PHOTO = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.html': 'text/html', '.md': 'text/markdown', '.txt': 'text/plain',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

function die(msg) {
  console.error('tg-send: ' + msg);
  process.exit(1);
}

/** Основная копия репозитория (из рабочей копии в .claude/worktrees — тоже она) */
function mainCheckout() {
  const here = dirname(fileURLToPath(import.meta.url));
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (common) return dirname(common);
  } catch {
    /* git нет — по месту скрипта */
  }
  return resolve(here, '..');
}

function config() {
  let token = process.env.SUPERMIND_TG_TOKEN?.trim();
  let chat = process.env.SUPERMIND_TG_CHAT?.trim();
  const file = join(mainCheckout(), 'server', '.env.telegram');
  if ((!token || !chat) && existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (!m) continue;
      if (m[1] === 'TELEGRAM_BOT_TOKEN') token ||= m[2];
      if (m[1] === 'TELEGRAM_CHAT_ID') chat ||= m[2].split(',')[0].trim();
    }
  }
  if (!token || !chat) die(`нет токена или чата: задайте SUPERMIND_TG_TOKEN и SUPERMIND_TG_CHAT или создайте ${file} (server/set-telegram-bot.ps1)`);
  return { token, chat };
}

const { token, chat } = config();
/** адрес Bot API (для проверки скрипта на локальной заглушке) */
const API = (process.env.SUPERMIND_TG_API || 'https://api.telegram.org').replace(/\/+$/, '');

async function call(method, fields, files = [], retry = true) {
  let body;
  let headers;
  if (!files.length) {
    body = JSON.stringify(fields);
    headers = { 'Content-Type': 'application/json' };
  } else {
    body = new FormData();
    for (const [k, v] of Object.entries(fields)) if (v !== undefined) body.set(k, typeof v === 'string' ? v : JSON.stringify(v));
    for (const [name, path] of files) body.set(name, await openAsBlob(path, { type: MIME[extname(path).toLowerCase()] ?? 'application/octet-stream' }), basename(path));
  }
  const r = await fetch(`${API}/bot${token}/${method}`, { method: 'POST', body, headers, signal: AbortSignal.timeout(15 * 60_000) });
  const j = await r.json().catch(() => ({}));
  // 429 «retry after N» (много сообщений подряд): ждём и повторяем один раз
  const wait = j.parameters?.retry_after;
  if (!j.ok && j.error_code === 429 && retry && wait > 0 && wait <= 120) {
    console.log(`tg-send: Telegram просит подождать ${wait} с…`);
    await new Promise((ok) => setTimeout(ok, wait * 1000 + 500));
    return call(method, fields, files, false);
  }
  if (!j.ok) die(`${method}: ${j.description ?? r.status}`);
  return j.result;
}

function parseArgs(argv) {
  const o = { files: [], caption: '', doc: false, silent: false, html: false, thumb: '', file: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? die(`после ${a} нужно значение`);
    if (a === '--caption') o.caption = next();
    else if (a === '--caption-file' || a === '--file') {
      const p = next();
      o[a === '--file' ? 'file' : 'caption'] = a === '--file' ? p : readFileSync(p, 'utf8').trim();
    } else if (a === '--doc') o.doc = true;
    else if (a === '--silent') o.silent = true;
    else if (a === '--html') o.html = true;
    else if (a === '--thumb') o.thumb = next();
    else o.files.push(a);
  }
  return o;
}

const common = (o) => ({ chat_id: chat, ...(o.silent ? { disable_notification: true } : {}) });
const fmt = (o) => (o.html ? { parse_mode: 'HTML' } : {});

async function sendText(text, o) {
  let rest = text.trim();
  if (!rest) die('пустой текст');
  const ids = [];
  while (rest) {
    // режем по переводу строки, чтобы не рвать слова
    let n = rest.length <= 4000 ? rest.length : rest.lastIndexOf('\n', 4000);
    if (n < 2000) n = Math.min(4000, rest.length);
    const part = rest.slice(0, n);
    rest = rest.slice(n).trimStart();
    ids.push((await call('sendMessage', { ...common(o), text: part, link_preview_options: { is_disabled: true }, ...fmt(o) })).message_id);
  }
  return ids;
}

function ffprobe(path) {
  try {
    const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', path], { encoding: 'utf8' });
    const j = JSON.parse(out);
    const s = j.streams?.[0] ?? {};
    return { width: s.width, height: s.height, duration: Math.round(Number(j.format?.duration) || 0) || undefined };
  } catch {
    return {};
  }
}

/** Видео тяжелее 50 МБ — пережать под 48 МБ (H.264 + AAC, faststart) во временную папку */
function shrinkVideo(path, tmp) {
  const { duration } = ffprobe(path);
  if (!duration) die(`${basename(path)}: больше 50 МБ, а ffprobe/ffmpeg нет — пережмите видео сами`);
  const kbit = Math.floor((48 * 8 * 1024) / duration) - 128;
  if (kbit < 300) die(`${basename(path)}: слишком длинное (${duration} с), в 50 МБ без потери качества не влезет — разбейте на части`);
  const out = join(tmp, basename(path, extname(path)) + '.mp4');
  console.log(`tg-send: ${basename(path)} — ${(statSync(path).size / MB).toFixed(1)} МБ, пережимаю под 48 МБ (${kbit} кбит/с)…`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path, '-c:v', 'libx264', '-preset', 'medium', '-b:v', `${kbit}k`, '-maxrate', `${Math.floor(kbit * 1.3)}k`, '-bufsize', `${kbit * 2}k`, '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out], { stdio: 'inherit' });
  if (statSync(out).size > LIMIT) die(`${basename(path)}: после пережатия всё ещё больше 50 МБ`);
  return out;
}

/** Обложка видео: Telegram берёт JPEG до 320 px и 200 КБ — уменьшаем ffmpeg (если его нет — как есть) */
function thumbOf(path, tmp) {
  if (!existsSync(path)) die(`нет обложки ${path}`);
  const out = join(tmp, 'thumb.jpg');
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path, '-vf', "scale='min(320,iw)':'min(320,ih)':force_original_aspect_ratio=decrease", '-q:v', '4', out], { stdio: 'ignore' });
    return out;
  } catch {
    return path;
  }
}

function kindOf(path, o) {
  const ext = extname(path).toLowerCase();
  if (o.doc) return 'document';
  if (VIDEO.has(ext)) return 'video';
  if (PHOTO.has(ext) && statSync(path).size <= PHOTO_LIMIT) return 'photo';
  return 'document';
}

async function sendFiles(o) {
  if (!o.files.length) die('не указаны файлы');
  const tmp = mkdtempSync(join(tmpdir(), 'tg-send-'));
  try {
    const items = o.files.map((p) => {
      const path = resolve(p);
      if (!existsSync(path)) die(`нет файла ${p}`);
      let kind = kindOf(path, o);
      let file = path;
      if (statSync(path).size > LIMIT) {
        if (kind === 'video') file = shrinkVideo(path, tmp);
        else die(`${basename(path)}: ${(statSync(path).size / MB).toFixed(1)} МБ — больше лимита Bot API 50 МБ (заархивируйте частями или пришлите ссылкой)`);
      }
      return { path: file, kind, name: basename(path) };
    });
    const longCaption = o.caption.length > 1024;
    const caption = longCaption ? '' : o.caption;
    const ids = [];
    const media = items.every((x) => x.kind === 'photo' || x.kind === 'video');
    const total = items.reduce((n, x) => n + statSync(x.path).size, 0);
    if (items.length >= 2 && items.length <= 10 && media && total <= LIMIT) {
      const group = items.map((x, i) => ({
        type: x.kind,
        media: `attach://f${i}`,
        ...(x.kind === 'video' ? { supports_streaming: true, ...ffprobe(x.path) } : {}),
        ...(i === 0 && caption ? { caption, ...fmt(o) } : {}),
      }));
      const res = await call('sendMediaGroup', { ...common(o), media: group }, items.map((x, i) => [`f${i}`, x.path]));
      ids.push(...res.map((m) => m.message_id));
    } else {
      for (const [i, x] of items.entries()) {
        const cap = i === 0 && caption ? { caption, ...fmt(o) } : {};
        let res;
        if (x.kind === 'video') {
          const files = [['video', x.path]];
          const thumb = o.thumb ? thumbOf(resolve(o.thumb), tmp) : '';
          if (thumb) files.push(['thumb0', thumb]);
          res = await call('sendVideo', { ...common(o), ...cap, ...(thumb ? { thumbnail: 'attach://thumb0' } : {}), supports_streaming: 'true', ...Object.fromEntries(Object.entries(ffprobe(x.path)).map(([k, v]) => [k, v === undefined ? undefined : String(v)])) }, files);
        } else if (x.kind === 'photo') res = await call('sendPhoto', { ...common(o), ...cap }, [['photo', x.path]]);
        else res = await call('sendDocument', { ...common(o), ...cap }, [['document', x.path]]);
        ids.push(res.message_id);
        console.log(`tg-send: ${x.name} → ${x.kind} (${(statSync(x.path).size / MB).toFixed(1)} МБ)`);
      }
    }
    if (longCaption) ids.push(...(await sendText(o.caption, o)));
    return ids;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const o = parseArgs(rest);
if (cmd === 'text') {
  const text = o.file ? readFileSync(o.file, 'utf8') : o.files.join(' ');
  const ids = await sendText(text, o);
  console.log(`ok: ${ids.length} сообщ.`);
} else if (cmd === 'send') {
  const ids = await sendFiles(o);
  console.log(`ok: ${ids.length} сообщ.`);
} else if (cmd === 'check') {
  const me = await call('getMe', {});
  const c = await call('getChat', { chat_id: chat });
  console.log(`ok: бот @${me.username}, чат ${c.title ?? [c.first_name, c.last_name].filter(Boolean).join(' ')} (${c.type})`);
} else {
  die('команды: text | send | check (подробности — в начале scripts/tg-send.mjs)');
}
