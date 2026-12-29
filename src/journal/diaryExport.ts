/** Дневник за период → один PDF: записи дней, настроение и заметки дня с фото. Закрытые замком заметки не попадают */
import { t } from '../i18n/index';
import type { Block } from '../notes/model';
import { todayYmd } from '../utils/mapTasks';
import { loadPlannerData } from './data';
import { diaryBlocks, diaryYears, monthTitle, ownBlocks, periodRange, type DiaryPeriod } from './diaryCore';

/** Ширина фото в файле, точек: больше на странице A4 не видно, а память телефона кончается */
const PHOTO = 1000;

async function shrink(src: string): Promise<HTMLImageElement | null> {
  const load = (s: string) =>
    new Promise<HTMLImageElement | null>((r) => {
      const img = new Image();
      img.onload = () => r(img);
      img.onerror = () => r(null);
      img.src = s;
    });
  const img = await load(src);
  if (!img?.naturalWidth || !img.naturalHeight) return null;
  if (img.naturalWidth <= PHOTO) return img;
  const c = document.createElement('canvas');
  c.width = PHOTO;
  c.height = Math.round((img.naturalHeight / img.naturalWidth) * PHOTO);
  const g = c.getContext('2d');
  if (!g) return img;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  const small = await load(c.toDataURL('image/jpeg', 0.82));
  c.width = c.height = 0;
  return small ?? img;
}

/** Дни, у которых есть незакрытая заметка дня: день → id */
async function openDailyNotes(): Promise<Map<string, string>> {
  const [{ ensureNotes }, { dailyNotes }] = await Promise.all([import('../notes/store'), import('../notes/daily')]);
  const locked = new Set((await ensureNotes()).notes.filter((n) => n.locked).map((n) => n.id));
  return new Map([...dailyNotes()].filter(([, id]) => !locked.has(id)));
}

export async function loadDiaryYears(): Promise<number[]> {
  const [p, notes] = await Promise.all([loadPlannerData(), openDailyNotes().catch(() => new Map<string, string>())]);
  return diaryYears(p.days, notes.keys());
}

/** Сохранить дневник файлом; false — за этот период записей нет */
export async function exportDiary(period: DiaryPeriod): Promise<boolean> {
  const today = todayYmd();
  const { from, to } = periodRange(period, today);
  const [p, daily, { loadNoteBody }] = await Promise.all([loadPlannerData(), openDailyNotes(), import('../notes/store')]);
  const notes = new Map<string, Block[]>();
  const images = new Map<string, HTMLImageElement>();
  for (const [ymd, id] of daily) {
    if (ymd < from || ymd > to) continue;
    const own: Block[] = [];
    // по одной заметке: оригиналы фото сразу отпускаем
    for (const b of ownBlocks((await loadNoteBody(id)).blocks, ymd)) {
      if (b.type !== 'image') {
        own.push(b);
        continue;
      }
      const key = `${ymd}:${b.id}`;
      const img = b.src ? await shrink(b.src) : null;
      if (img) images.set(key, img);
      if (img || b.caption?.trim()) own.push({ ...b, id: key, src: '' });
    }
    if (own.length) notes.set(ymd, own);
  }
  const blocks = diaryBlocks(p.days, notes, from, to);
  if (!blocks.length) return false;
  const title = [t('Дневник'), period === 'all' ? '' : period === 'month' ? monthTitle(today.slice(0, 7)) : period].filter(Boolean).join(' · ');
  const [{ notePdf }, { downloadBlob, safeFilename }] = await Promise.all([import('../notes/notePdf'), import('../io/download')]);
  await downloadBlob(await notePdf(title, blocks, images), `${safeFilename(title)}.pdf`);
  return true;
}
