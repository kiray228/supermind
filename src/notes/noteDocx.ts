/** Заметка → Word (.docx): настоящие заголовки и текст, который можно править. Упаковка файла — общая с картами (io/office.ts) */
import { t } from '../i18n/index';
import { escXml, stripInvalidXml } from '../io/common';
import { packDocx, type DocxMedia, type DocxRel, docxHyperlink, docxImageRel } from '../io/office';
import { type Block, bulletGlyph, fmtDuration, listLabel, listLevels, listNumbers } from './model';
import { inlineRuns, type InlineRun } from './inlineRuns';
import { isRtl } from './paperCore';

export interface DocxImage {
  data: Uint8Array;
  ext: 'jpeg' | 'png' | 'gif';
  w: number;
  h: number;
}

const EMU = 9525; // в точке экрана
const MAX_W = 5_900_000;
const MAX_H = 7_600_000;

const run = (r: InlineRun, extra = '') => {
  const p =
    (r.href ? '<w:rStyle w:val="Hyperlink"/>' : '') +
    (r.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '') +
    (r.bold ? '<w:b/>' : '') +
    (r.italic ? '<w:i/>' : '') +
    (r.strike ? '<w:strike/>' : '') +
    (r.mark ? '<w:highlight w:val="yellow"/>' : '') +
    (r.code ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF0F3"/>' : '') +
    extra;
  const text = r.text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((x) => `<w:t xml:space="preserve">${escXml(stripInvalidXml(x))}</w:t>`)
    .join('<w:br/>');
  return `<w:r>${p ? `<w:rPr>${p}</w:rPr>` : ''}${text}</w:r>`;
};

export function noteDocx(title: string, blocks: Block[], images: Map<string, DocxImage>): Promise<Blob> {
  const rels: DocxRel[] = [];
  const media: DocxMedia[] = [];
  const body: string[] = [];
  const relId = () => `rId${rels.length + 2}`;
  const runs = (list: InlineRun[]) =>
    list
      .map((r) => {
        if (!r.href) return run(r);
        const id = relId();
        rels.push(docxHyperlink(id, r.href));
        return `<w:hyperlink r:id="${id}" w:history="1">${run(r)}</w:hyperlink>`;
      })
      .join('');
  /** абзац справа налево (арабский, иврит): свойство стоит перед отступами — порядок в формате строгий */
  let rtl = false;
  const para = (content: string, pPr = '') => {
    const p = !rtl ? pPr : /<w:spacing/.test(pPr) ? pPr.replace('<w:spacing', '<w:bidi/><w:spacing') : pPr + '<w:bidi/>';
    body.push(`<w:p>${p ? `<w:pPr>${p}</w:pPr>` : ''}${rtl ? content.replace(/<w:r>(<w:rPr>(.*?)<\/w:rPr>)?(?=<w:t[ >])/g, (_, _p, x?: string) => `<w:r><w:rPr>${x ?? ''}<w:rtl/></w:rPr>`) : content}</w:p>`);
  };
  const style = (s: string) => `<w:pStyle w:val="${s}"/>`;
  const SHADE = '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>';

  if (title.trim()) para(run({ text: title.trim() }), style('Title'));
  const levels = listLevels(blocks);
  const nums = listNumbers(blocks, levels);
  blocks.forEach((b, i) => {
    const rs = inlineRuns(b.text ?? '');
    rtl = isRtl(rs.map((r) => r.text).join(''));
    const item = (sign: string) => {
      const left = 400 + levels[i] * 400;
      para(run({ text: sign }) + '<w:r><w:tab/></w:r>' + runs(b.type === 'todo' && b.checked ? rs.map((r) => ({ ...r, strike: true })) : rs), `<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${left}" w:hanging="400"/>`);
    };
    switch (b.type) {
      case 'h1':
      case 'h2':
      case 'h3':
        return para(runs(rs), style('Heading' + b.type[1]));
      case 'bullet':
        return item(bulletGlyph(levels[i]));
      case 'number':
        return item(listLabel(nums[i], levels[i]));
      case 'todo':
        return item(b.checked ? '☑' : '☐');
      case 'quote':
        return para(runs(rs), style('Note') + '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="C5CAD3"/></w:pBdr>');
      case 'callout':
        return para(run({ text: '💡 ' }) + runs(rs), SHADE);
      case 'code':
        return para(run({ text: b.text ?? '', code: true }), SHADE);
      case 'divider':
        return para('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="C5CAD3"/></w:pBdr>');
      case 'image': {
        const im = images.get(b.id);
        if (!im) return para(run({ text: b.caption ? t('*[Изображение: {name}]*', { name: b.caption }).replace(/\*/g, '') : t('*[Изображение]*').replace(/\*/g, ''), italic: true }));
        const id = relId();
        const name = `image${media.length + 1}.${im.ext}`;
        rels.push(docxImageRel(id, name));
        media.push({ name, data: im.data });
        const k = Math.min(1, MAX_W / (im.w * EMU), MAX_H / (im.h * EMU));
        const size = `cx="${Math.round(im.w * EMU * k)}" cy="${Math.round(im.h * EMU * k)}"`;
        const n = media.length;
        const A = 'http://schemas.openxmlformats.org/drawingml/2006/';
        para(
          `<w:r><w:drawing><wp:inline xmlns:wp="${A}wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${n}" name="${name}" descr="${escXml(stripInvalidXml(b.caption ?? ''))}"/>` +
            `<a:graphic xmlns:a="${A}main"><a:graphicData uri="${A}picture"><pic:pic xmlns:pic="${A}picture"><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>` +
            `<pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`,
        );
        if (b.caption?.trim()) para(run({ text: b.caption.trim() }), style('Note'));
        return;
      }
      case 'audio':
        para(run({ text: `🎤 ${t('Голосовая запись')}${b.duration ? ' · ' + fmtDuration(b.duration) : ''}`, bold: true }));
        if (b.transcript?.trim()) para(run({ text: b.transcript.trim() }));
        return;
      default:
        return para(runs(rs));
    }
  });
  return packDocx(title || t('Заметка'), body.join(''), rels, media);
}
