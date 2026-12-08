// Минимальный клиент Chrome DevTools Protocol для Edge/Chrome без зависимостей (WebSocket есть в Node 22+).
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ port, profile, lang }) {
  rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const proc = spawn(
    EDGE,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--lang=${lang}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--hide-scrollbars',
      '--force-color-profile=srgb',
      '--font-render-hinting=none',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let ws;
  for (let i = 0; i < 240; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) {
        ws = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      /* ещё запускается */
    }
    await sleep(250);
  }
  if (!ws) throw new Error('Edge не запустился');
  const cdp = await connect(ws);
  cdp.close = () => {
    try {
      cdp.socket.close();
    } catch {
      /* уже закрыт */
    }
    proc.kill();
  };
  return cdp;
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((res, rej) => {
    socket.onopen = res;
    socket.onerror = rej;
  });
  let id = 0;
  const pending = new Map();
  const handlers = new Map();
  socket.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message + (msg.error.data ? ': ' + msg.error.data : '')));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const h of handlers.get(msg.method) ?? []) h(msg.params);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      socket.send(JSON.stringify({ id: n, method, params }));
    });
  const on = (method, fn) => {
    if (!handlers.has(method)) handlers.set(method, []);
    handlers.get(method).push(fn);
  };
  /** выполнить выражение в странице (можно await), вернуть значение */
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('В странице: ' + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value;
  };
  return { socket, send, on, evaluate };
}
