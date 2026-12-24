/** Скачать заметку файлом: PDF, Word или Markdown. У заметки дня в файл идёт и общая запись дня */
import { t } from '../i18n/index';
import { downloadBlob, downloadText, safeFilename } from '../io/download';
import { blocksWithJournal } from './dayJournal';
import { type Block, type NoteBody, noteToMarkdown } from './model';
import type { DocxImage } from './noteDocx';

export type NoteFile = 'pdf' | 'docx' | 'md';

const load = (src: string) =>
  new Promise<HTMLImageElement | null>((r) => {
    const img = new Image();
    img.onload = () => r(img);
    img.onerror = () => r(null);
    img.src = src;
  });

async function imagesOf(blocks: Block[]): Promise<Map<string, HTMLImageElement>> {
  const out = new Map<string, HTMLImageElement>();
  for (const b of blocks) {
    const img = b.type === 'image' && b.src ? await load(b.src) : null;
    if (img?.naturalWidth && img.naturalHeight) out.set(b.id, img);
  }
  return out;
}

/** Word понимает JPEG, PNG и GIF — остальное (webp, svg) перерисовать в JPEG */
async function forWord(images: Map<string, HTMLImageElement>): Promise<Map<string, DocxImage>> {
  const out = new Map<string, DocxImage>();
  for (const [id, img] of images) {
    let src = img.src;
    let ext = /^data:image\/(jpeg|png|gif)[;,]/.exec(src)?.[1] as DocxImage['ext'] | undefined;
    if (!ext) {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0);
      src = c.toDataURL('image/jpeg', 0.9);
      ext = 'jpeg';
    }
    out.set(id, { data: new Uint8Array(await (await fetch(src)).arrayBuffer()), ext, w: img.naturalWidth, h: img.naturalHeight });
  }
  return out;
}

export async function noteFile(kind: Exclude<NoteFile, 'md'>, title: string, blocks: Block[]): Promise<Blob> {
  const images = await imagesOf(blocks);
  return kind === 'pdf' ? (await import('./notePdf')).notePdf(title, blocks, images) : (await import('./noteDocx')).noteDocx(title, blocks, await forWord(images));
}

export async function exportNote(kind: NoteFile, body: NoteBody, day?: string): Promise<void> {
  const blocks = await blocksWithJournal(body.blocks, day);
  const name = `${safeFilename(body.title.trim() || t('Заметка'))}.${kind}`;
  if (kind === 'md') return downloadText(noteToMarkdown({ ...body, blocks }, { media: true }), name, 'text/markdown');
  return downloadBlob(await noteFile(kind, body.title.trim(), blocks), name);
}
