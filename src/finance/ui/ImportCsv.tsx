import { useMemo, useState } from 'react';
import { FileArrowUp } from '@phosphor-icons/react';
import { pickFile } from '../../io/download';
import { toast } from '../../store/appStore';
import { categoryMap, curSymbol, dateShort, fmtMoney, sortedAccounts, sortedCategories, type FinanceData } from '../model';
import { buildImport, detectDelimiter, dropPreamble, guessColumns, looksLikeHeader, parseCsv, type ColumnMap } from '../csv';
import { addTransactions, setCategoryWords, undoable } from '../store';
import { looseGroups, withWords, wordsOf, type LooseGroup } from '../words';
import { Sheet, SwitchLine } from './common';
import { Choice } from '../../ui/kit/Choice';
import { t, nw, quoted } from '../../i18n/index';

interface Loaded {
  name: string;
  rows: string[][];
  delim: string;
}

/** Читает текст файла: UTF-8, а если похоже на Windows-1251 — перечитывает в ней */
async function readText(f: File): Promise<string> {
  const buf = await f.arrayBuffer();
  const utf = new TextDecoder('utf-8').decode(buf);
  if (!utf.includes('�')) return utf;
  try {
    return new TextDecoder('windows-1251').decode(buf);
  } catch {
    return utf;
  }
}

export function ImportCsvSheet({ data, onClose }: { data: FinanceData; onClose: () => void }) {
  const [file, setFile] = useState<Loaded | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<ColumnMap>({ date: 0, amount: 1, description: 2, category: -1 });
  const [invert, setInvert] = useState(false);
  const accounts = sortedAccounts(data);
  const [accountId, setAccountId] = useState(data.prefs.lastAccountId && accounts.some((a) => a.id === data.prefs.lastAccountId) ? data.prefs.lastAccountId : (accounts[0]?.id ?? ''));
  const cats = useMemo(() => categoryMap(data), [data]);
  const acc = accounts.find((a) => a.id === accountId);

  const choose = async () => {
    const f = await pickFile('.csv,text/csv,text/plain');
    if (!f) return;
    try {
      const text = await readText(f);
      const delim = detectDelimiter(text);
      const rows = dropPreamble(parseCsv(text, delim));
      if (!rows.length) return toast(t('Файл пустой'));
      const header = looksLikeHeader(rows[0]);
      setHasHeader(header);
      setMap(header ? guessColumns(rows[0]) : guessColumns([]));
      setFile({ name: f.name, rows, delim });
    } catch {
      toast(t('Не удалось прочитать файл'));
    }
  };

  const body = file ? (hasHeader ? file.rows.slice(1) : file.rows) : [];
  const width = file ? Math.max(...file.rows.slice(0, 20).map((r) => r.length)) : 0;
  const colName = (i: number) => (file && hasHeader ? file.rows[0][i] || t('Столбец {n}', { n: i + 1 }) : t('Столбец {n}', { n: i + 1 })) + (body[0]?.[i] ? ` — ${body[0][i].slice(0, 24)}` : '');
  // что не распределилось само — спросить один раз на название; ответ запомнится словом категории
  const [picks, setPicks] = useState<Record<string, string>>({});
  const plain = useMemo(() => (file && accountId ? buildImport(data, body, map, accountId, { invert }) : null), [file, data, map, accountId, invert, hasHeader]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => looseGroups(plain?.items ?? []), [plain]);
  const chosen = useMemo(() => groups.filter((g) => picks[g.key]), [groups, picks]);
  const preview = useMemo(() => {
    if (!chosen.length) return plain;
    const catWords = chosen.reduce((w, g) => withWords(w, data.categories, g.kind, picks[g.key], [...wordsOf(w, picks[g.key]), g.word]), data.prefs.catWords);
    return buildImport({ ...data, prefs: { ...data.prefs, catWords } }, body, map, accountId, { invert });
  }, [plain, chosen, picks]); // eslint-disable-line react-hooks/exhaustive-deps
  const loose = preview?.items.filter((x) => !x.categoryId).length ?? 0;
  const catOptions = (g: LooseGroup) => [{ value: '', label: t('Без категории') }, ...sortedCategories(data, g.kind).map((c) => ({ value: c.id, label: `${c.emoji} ${c.name}` }))];

  const run = () => {
    if (!preview || !preview.items.length) return toast(t('Нечего импортировать'));
    let n = 0;
    const undo = undoable(() => {
      let words = data.prefs.catWords;
      for (const g of chosen) {
        const list = [...wordsOf(words, picks[g.key]), g.word];
        words = withWords(words, data.categories, g.kind, picks[g.key], list);
        setCategoryWords(picks[g.key], g.kind, list);
      }
      n = addTransactions(preview.items).length;
    });
    toast(
      preview.duplicates
        ? t('Импортировано операций: {n}, пропущено дубликатов: {dup}', { n, dup: preview.duplicates })
        : t('Импортировано операций: {n}', { n }),
      { label: t('Вернуть'), run: undo },
    );
    onClose();
  };

  const colSelect = (key: keyof ColumnMap, label: string, optional = false) => (
    <Choice
      label={label}
      value={String(map[key])}
      onChange={(v) => setMap({ ...map, [key]: Number(v) })}
      options={[...(optional ? [{ value: '-1', label: t('— нет —') }] : []), ...Array.from({ length: width }, (_, i) => ({ value: String(i), label: colName(i) }))]}
    />
  );

  return (
    <Sheet
      title={t('Импорт из CSV')}
      onClose={onClose}
      className="fn-import"
      width={640}
      size={file ? 'tall' : undefined}
      primary={
        file
          ? { label: t('Импортировать') + (preview?.items.length ? ` (${preview.items.length})` : ''), onClick: run, disabled: !preview?.items.length }
          : { label: t('Выбрать файл'), onClick: () => void choose() }
      }
    >
      {!file ? (
        <div className="fn-import-start">
          <FileArrowUp size={40} className="fn-import-ic" aria-hidden="true" />
          <p className="small muted">
            {t('Выгрузите выписку из банка в формате CSV и выберите файл. Нужны столбцы с датой и суммой (отрицательная сумма — расход). Категории подберутся автоматически по описанию.')}
          </p>
        </div>
      ) : (
        <div className="fn-form-stack">
          <div className="fn-import-file">
            <span className="grow ellipsis muted">
              {file.name} · {nw(file.rows.length, 'строка', 'строки', 'строк')} · {t('разделитель «{d}»', { d: file.delim === '\t' ? 'Tab' : file.delim })}
            </span>
            <button type="button" className="fn-link fn-link-44" onClick={() => void choose()}>
              {t('Другой файл')}
            </button>
          </div>
          <SwitchLine title={t('Первая строка — заголовки')} checked={hasHeader} onChange={setHasHeader} />
          <div className="fn-grid2">
            {colSelect('date', t('Дата'))}
            {colSelect('amount', t('Сумма'))}
            {colSelect('description', t('Описание'), true)}
            {colSelect('category', t('Категория (необязательно)'), true)}
          </div>
          <Choice label={t('На счёт')} value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: `${a.emoji} ${a.name}`, hint: curSymbol(a.currency) }))} />
          <SwitchLine title={t('Расходы в файле — положительные числа (поменять знак)')} checked={invert} onChange={setInvert} />

          {preview && (
            <>
              <div className="row small fn-import-stats">
                <span className="fn-pos">{t('Новых: {n}', { n: preview.items.length })}</span>
                {preview.duplicates > 0 && <span className="muted">{t('Дубликатов: {n}', { n: preview.duplicates })}</span>}
                {preview.errors > 0 && <span className="fn-warn-text">{t('Не распознано: {n}', { n: preview.errors })}</span>}
                {loose > 0 && <span className="muted">{t('Без категории: {n}', { n: loose })}</span>}
              </div>
              {groups.length > 0 && (
                <div className="fn-form-stack">
                  <p className="fn-muted-p">{t('Куда отнести? Приложение запомнит и дальше будет ставить категорию само.')}</p>
                  {groups.map((g) => (
                    <Choice
                      key={g.key}
                      label={`${quoted(g.word)} · ${nw(g.n, 'операция', 'операции', 'операций')}`}
                      title={g.sample}
                      value={picks[g.key] ?? ''}
                      onChange={(v) => setPicks({ ...picks, [g.key]: v })}
                      options={catOptions(g)}
                    />
                  ))}
                </div>
              )}
              <div className="fn-import-preview">
                {preview.items.slice(0, 8).map((x, i) => {
                  const c = x.categoryId ? cats.get(x.categoryId) : undefined;
                  return (
                    <div key={i} className="fn-import-row small">
                      <span className="faint fn-import-date">{dateShort(x.date)}</span>
                      <span className="grow ellipsis">
                        {c ? `${c.emoji} ` : '❔ '}
                        {x.note || c?.name || t('Без описания')}
                      </span>
                      <span className={x.type === 'income' ? 'fn-pos' : ''}>{fmtMoney(x.type === 'income' ? x.amount : -x.amount, acc?.currency ?? '', { sign: true })}</span>
                    </div>
                  );
                })}
                {preview.items.length > 8 && <div className="tiny faint">{t('…и ещё {n}', { n: preview.items.length - 8 })}</div>}
                {!preview.items.length && <div className="small muted">{t('Проверьте, правильно ли выбраны столбцы с датой и суммой.')}</div>}
              </div>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}
