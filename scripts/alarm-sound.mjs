// Звук уведомления-будильника для iPhone без AlarmKit: public/sm-alarm.wav, 29 с «би-би-би — пауза».
// iOS играет звук уведомления не дольше 30 с. Запуск: node scripts/alarm-sound.mjs
import { writeFileSync } from 'node:fs';
const RATE = 11025, SEC = 29, n = RATE * SEC;
const pcm = Buffer.alloc(n * 2);
for (let i = 0; i < n; i++) {
  const at = (i / RATE) % 1.5, k = Math.floor(at / 0.22), p = at - k * 0.22;
  if (k > 2 || p > 0.17) continue;
  const f = k === 2 ? 1175 : 988, edge = Math.min(1, p / 0.01, (0.17 - p) / 0.02);
  // меандр с приглушёнными верхами: громкий, но без скрежета
  const w = 2 * Math.PI * f * p;
  pcm.writeInt16LE(Math.round(26000 * edge * (Math.sin(w) + Math.sin(3 * w) / 3 + Math.sin(5 * w) / 8) / 1.05), i * 2);
}
const h = Buffer.alloc(44);
h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
writeFileSync(new URL('../public/sm-alarm.wav', import.meta.url), Buffer.concat([h, pcm]));
