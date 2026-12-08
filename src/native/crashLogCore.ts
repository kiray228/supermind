/** Файл падения Android (CrashLog.java): 1-я строка — вид (native/webview), 2-я — телефон, дальше — причина и стек */
export function parseCrash(text: string): { message: string; stack: string } | null {
  const lines = text.split('\n');
  if (lines.length < 3 || !lines[0].trim()) return null;
  const [kind, device, first, ...rest] = lines;
  return { message: `Android crash (${kind.trim()}): ${first.trim()} · ${device.trim()}`.slice(0, 480), stack: rest.join('\n') };
}
