import './report-card.css';
import { useEffect, useMemo, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { FileText, Printer, Search } from 'lucide-react';
import type { Language, SchoolData } from './school-data';
import { friendlyError } from './errors';
import { LoadingBlock } from './ui/loading';
import { LensRow } from './glass-nav';
import { Modal } from './ui/modal';
import { Select } from './ui/select';
import { lessonSubjectName } from './today';
import { markBand } from './marks';

/*
 * The quarter report card («табель») of the 100-point system: 10 for the ordinary marks, 50 for the БСБ,
 * 40 for the ЧСБ. The same card for the pupil, the parent, the class teacher and the director;
 * it prints as an official-looking A4 page («Save as PDF» in the print window).
 */
const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

export type CardWork = { id: string; kind: 'bsb' | 'chsb'; number: number; title: string; max: number; points: number | null; absent: boolean; retake: string };
type CardQuarter = { quarter: number; formative: number | null; marks: number; bsb: number | null; chsb: number | null; total: number | null; five: number | null; sofar: number | null; works: CardWork[]; need: { max: number; need: Array<{ five: number; points: number | null }> } | null };
type CardSubject = { subject: string; hours: number; teacher: string; quarters: CardQuarter[]; year: { total: number; five: number; quarters: number } | null };
export type Card = { student: { id: string; name: string }; classId: string; className: string; scale: 100 | 10; homeroom: string; subjects: CardSubject[]; missed: Array<{ quarter: number; absent: number; excused: number }> };
export type CardData = { school: string; year: number; quarters: Array<{ start: string; end: string }>; current: number; cards: Card[] };

export const workName = (language: Language, kind: string, number: number) => (kind === 'chsb' ? t(language, 'ChSB', 'ЧСБ', 'Final test') : `${t(language, 'BSB', 'БСБ', 'Chapter test')} ${number}`);
export const ROMAN = ['I', 'II', 'III', 'IV'];
export const quarterLabel = (language: Language, quarter: number) => t(language, `${quarter}-chorak`, `${quarter} четверть`, `Quarter ${quarter}`);
const num = (value: number | null) => (value === null ? '—' : String(value).replace('.', ','));
const Five = ({ value }: { value: number | null }) => (value === null ? <span className="muted">—</span> : <span className={`grade-mark m${value}`}>{value}</span>);
const sorted = (card: Card, language: Language) => [...card.subjects].sort((a, b) => lessonSubjectName(a.subject, language).localeCompare(lessonSubjectName(b.subject, language)));
const hasAnything = (row: CardQuarter) => row.marks > 0 || row.works.length > 0;

export function QuarterChips({ value, onChange, language, year = false }: { value: number; onChange: (quarter: number) => void; language: Language; year?: boolean }) {
  return (
    <LensRow>
      {[1, 2, 3, 4].map((quarter) => <button key={quarter} type="button" role="tab" aria-selected={value === quarter} aria-label={quarterLabel(language, quarter)} className={value === quarter ? 'on' : ''} onClick={() => onChange(quarter)}>{ROMAN[quarter - 1]}</button>)}
      {year && <button type="button" role="tab" aria-selected={value === 5} className={value === 5 ? 'on' : ''} onClick={() => onChange(5)}>{t(language, 'Yil', 'Год', 'Year')}</button>}
    </LensRow>
  );
}

/** «До 5: 33 из 40 на ЧСБ» — the nearest marks still in reach. */
function Forecast({ row, language }: { row: CardQuarter; language: Language }) {
  if (!row.need) return null;
  const { max, need } = row.need;
  const reach = need.filter((item) => item.points !== null);
  const sure = reach.find((item) => item.points === 0);
  const goals = reach.filter((item) => item.points! > 0 && (!sure || item.five > sure.five)).slice(0, 2);
  return (
    <span className="rc-need">
      {sure && <span>{t(language, `${sure.five} baho ta’minlangan.`, `${sure.five} уже обеспечена.`, `A ${sure.five} is already secured.`)}</span>}
      {goals.map((item) => <span key={item.five} className={`rc-goal m${item.five}`}>{t(language, `«${item.five}» uchun ChSBda ${max} dan ${item.points} ball`, `на ${item.five} нужно ${item.points} из ${max} на ЧСБ`, `a ${item.five} needs ${item.points} of ${max} in the final test`)}</span>)}
      {!reach.length && <span>{t(language, 'O‘qituvchidan yordam so‘rang.', 'Обратитесь к учителю за помощью.', 'Ask the teacher for help.')}</span>}
    </span>
  );
}

export function ReportCardView({ data, card, language, onPrint = true }: { data: CardData; card: Card; language: Language; onPrint?: boolean }) {
  const [quarter, setQuarter] = useState(data.current);
  const [open, setOpen] = useState<CardSubject | null>(null);
  const subjects = sorted(card, language);
  const missed = card.missed[Math.min(quarter, 4) - 1];
  const points = card.scale === 100;
  const rows = quarter === 5 ? subjects : subjects.filter((item) => item.hours > 0 || hasAnything(item.quarters[quarter - 1]!));
  const ready = quarter < 5 ? rows.filter((item) => item.quarters[quarter - 1]!.total !== null).length : 0;
  return (
    <div className="rc">
      <div className="rc-bar">
        <QuarterChips value={quarter} onChange={setQuarter} language={language} year />
        {onPrint && <button type="button" className="btn small" onClick={() => printCards(data, [card], quarter, language)}><Printer size={14} /> {t(language, 'Chop etish / PDF', 'Печать / PDF', 'Print / PDF')}</button>}
      </div>
      {rows.length === 0 ? <p className="muted">{t(language, 'Bu chorakda hali baho yo‘q.', 'За эту четверть оценок пока нет.', 'No marks in this quarter yet.')}</p> : quarter === 5 ? (
        <><p className="muted rc-hint">{t(language, 'Yil bahosi — yopilgan choraklarning o‘rtachasi.', 'Год — среднее по закрытым четвертям.', 'The year is the average of the finished quarters.')}</p><div className="journal-scroll"><table className="grade-table rc-table rc-year">
          <thead><tr><th>{t(language, 'Fan', 'Предмет', 'Subject')}</th>{ROMAN.map((name) => <th key={name}>{name}</th>)}<th>{t(language, 'Yil', 'Год', 'Year')}</th></tr></thead>
          <tbody>{rows.map((item) => (
            <tr key={item.subject}><td><b>{lessonSubjectName(item.subject, language)}</b></td>
              {item.quarters.map((row) => <td key={row.quarter}>{points ? <Five value={row.five} /> : row.formative === null ? '—' : num(row.formative)}</td>)}
              <td>{points ? item.year ? <><b>{item.year.total}</b> <Five value={item.year.five} /></> : '—' : num(average(item.quarters.map((row) => row.formative)))}</td></tr>
          ))}</tbody>
        </table></div></>
      ) : (
        <>
          {points && <p className="muted rc-hint">{ready === rows.length
            ? t(language, 'Chorak yopildi: barcha fanlardan yakuniy ball bor.', 'Четверть закрыта: по всем предметам есть итог.', 'The quarter is complete.')
            : t(language, `Yakuniy ball: ${rows.length} fandan ${ready} tasida. Qolganlari hali hisoblanmoqda.`, `Итог есть по ${ready} из ${rows.length} предметов. Остальные ещё идут.`, `${ready} of ${rows.length} subjects are complete.`)}</p>}
          <div className="rc-list" role="list">
            {points && <div className="rc-row rc-head" aria-hidden="true"><span>{t(language, 'Fan', 'Предмет', 'Subject')}</span><span>{t(language, 'Baholar', 'Оценки', 'Marks')}<small>10</small></span><span>{t(language, 'BSB', 'БСБ', 'Chapter')}<small>50</small></span><span>{t(language, 'ChSB', 'ЧСБ', 'Final')}<small>40</small></span><span>{t(language, 'Jami', 'Всего', 'Total')}<small>100</small></span><span>{t(language, 'Baho', 'Оценка', 'Mark')}</span></div>}
            {rows.map((item) => {
              const row = item.quarters[quarter - 1]!;
              return points ? (
                <button type="button" role="listitem" key={item.subject} className="rc-row" onClick={() => setOpen(item)}>
                  <span className="rc-subject"><b>{lessonSubjectName(item.subject, language)}</b><Forecast row={row} language={language} /></span>
                  <span data-label={t(language, 'Baholar', 'Оценки', 'Marks')}>{num(row.formative)}</span>
                  <span data-label={t(language, 'BSB', 'БСБ', 'Chapter')}>{num(row.bsb)}</span>
                  <span data-label={t(language, 'ChSB', 'ЧСБ', 'Final')}>{num(row.chsb)}</span>
                  <span data-label={t(language, 'Jami', 'Всего', 'Total')}><b>{num(row.total)}</b></span>
                  <span data-label={t(language, 'Baho', 'Оценка', 'Mark')}>{row.five !== null ? <Five value={row.five} /> : row.sofar !== null && row.works.length > 0 ? <small className="muted">{t(language, 'hozircha', 'пока', 'so far')} {row.sofar}%</small> : <span className="muted">—</span>}</span>
                </button>
              ) : (
                <div role="listitem" key={item.subject} className="rc-row rc-plain"><span className="rc-subject"><b>{lessonSubjectName(item.subject, language)}</b></span><span>{row.formative === null ? '—' : <span className={`grade-mark ${markBand(row.formative)}`}>{num(row.formative)}</span>}</span></div>
              );
            })}
          </div>
        </>
      )}
      {quarter < 5 && missed && <p className="rc-missed">{t(language, 'Qoldirilgan darslar', 'Пропущено уроков', 'Missed lessons')}: <b>{missed.absent + missed.excused}</b>{missed.excused > 0 && <span className="muted"> · {t(language, 'sababli', 'по уважительной причине', 'excused')}: {missed.excused}</span>}</p>}
      {open && quarter < 5 && (() => {
        const row = open.quarters[quarter - 1]!;
        return (
          <Modal title={`${lessonSubjectName(open.subject, language)} · ${quarterLabel(language, quarter)}`} onClose={() => setOpen(null)}>
            <ul className="rc-works">
              <li><span><b>{t(language, 'Dars va uy vazifasi baholari', 'Оценки за уроки и домашние задания', 'Lesson and homework marks')}</b><small className="muted">{t(language, `${row.marks} ta baho o‘rtachasi`, `среднее из ${row.marks}`, `average of ${row.marks}`)}</small></span><b>{num(row.formative)} / 10</b></li>
              {row.works.map((work) => (
                <li key={work.id}><span><b>{workName(language, work.kind, work.number)}</b>{work.title && <small className="muted">{work.title}</small>}{work.retake && <small className="muted">{t(language, 'qayta topshirgan', 'пересдача', 'retake')}</small>}</span>
                  <b>{work.points !== null ? `${work.points} / ${work.max}` : work.absent ? t(language, 'qayta topshirish kerak', 'нужна пересдача', 'retake needed') : t(language, 'ball qo‘yilmagan', 'балл не поставлен', 'no points yet')}</b></li>
              ))}
              {row.works.length === 0 && <li><span className="muted">{t(language, 'BSB va ChSB hali bo‘lmagan.', 'БСБ и ЧСБ ещё не было.', 'No tests yet.')}</span></li>}
              {row.total !== null && <li className="rc-sum"><span><b>{t(language, 'Jami', 'Всего', 'Total')}</b><small className="muted">{num(row.formative)} + {num(row.bsb)} + {num(row.chsb)}</small></span><b>{row.total} <Five value={row.five} /></b></li>}
            </ul>
            <Forecast row={row} language={language} />
            {open.teacher && <p className="muted">{t(language, 'O‘qituvchi', 'Учитель', 'Teacher')}: {open.teacher}</p>}
            <p className="muted rc-rule">{t(language, '86 dan — 5, 66 dan — 4, 30 dan — 3.', 'От 86 — 5, от 66 — 4, от 30 — 3.', 'From 86 — 5, from 66 — 4, from 30 — 3.')}</p>
          </Modal>
        );
      })()}
    </div>
  );
}
const average = (values: Array<number | null>) => { const known = values.filter((value): value is number => value !== null); return known.length ? Math.round((known.reduce((a, b) => a + b, 0) / known.length) * 10) / 10 : null; };

function useCards(url: string | null) {
  const [state, setState] = useState<{ url: string | null; data: CardData | null; error: unknown }>({ url: null, data: null, error: null });
  useEffect(() => {
    if (!url) return;
    let alive = true;
    customFetch<CardData>(url, { method: 'GET' }).then((data) => { if (alive) setState({ url, data, error: null }); }).catch((error) => { if (alive) setState({ url, data: null, error }); });
    return () => { alive = false; };
  }, [url]);
  return state.url === url ? state : { data: null, error: null };
}

/** The pupil's own card, or a parent's child. */
export function OneReportCard({ url, language, title = true }: { url: string; language: Language; title?: boolean }) {
  const { data, error } = useCards(url);
  return (
    <section className="panel rc-panel">
      {title && <div className="section-head"><h2><FileText size={16} /> {t(language, 'Chorak tabeli', 'Табель', 'Report card')}</h2></div>}
      {error ? <div className="notice" role="alert">{friendlyError(error, language)}</div> : !data ? <LoadingBlock language={language} kind="inline" />
        : data.cards[0] ? <ReportCardView data={data} card={data.cards[0]} language={language} /> : <p className="muted">{t(language, 'Hali sinfga qo‘shilmagan.', 'Ученик ещё не добавлен в класс.', 'Not in a class yet.')}</p>}
    </section>
  );
}

/** The whole class: one line per pupil, one column per subject. */
export function ClassReportCards({ classId, language }: { classId: string; language: Language }) {
  const { data, error } = useCards(`/api/classes/${classId}/report-cards`);
  const [picked, setQuarter] = useState(0);
  const [open, setOpen] = useState('');
  const [query, setQuery] = useState('');
  const subjects = useMemo(() => {
    const names = new Map<string, string>();
    for (const card of data?.cards ?? []) for (const item of card.subjects) if (!names.has(lessonSubjectName(item.subject, language))) names.set(lessonSubjectName(item.subject, language), item.subject);
    return [...names.keys()].sort((a, b) => a.localeCompare(b));
  }, [data, language]);
  if (error) return <div className="notice" role="alert">{friendlyError(error, language)}</div>;
  if (!data) return <LoadingBlock language={language} kind="inline" />;
  if (!data.cards.length) return <p className="muted">{t(language, 'Sinfda hali o‘quvchi yo‘q.', 'В классе пока нет учеников.', 'No pupils in this class yet.')}</p>;
  const quarter = picked || data.current;
  const cards = data.cards.filter((card) => card.student.name.toLowerCase().includes(query.trim().toLowerCase()));
  const opened = data.cards.find((card) => card.student.id === open);
  const scale = data.cards[0]!.scale;
  const cell = (card: Card, name: string) => {
    const item = card.subjects.find((row) => lessonSubjectName(row.subject, language) === name);
    if (!item) return '';
    if (scale === 10) return num(quarter === 5 ? average(item.quarters.map((row) => row.formative)) : item.quarters[quarter - 1]!.formative);
    const five = quarter === 5 ? item.year?.five ?? null : item.quarters[quarter - 1]!.five;
    const total = quarter === 5 ? item.year?.total ?? null : item.quarters[quarter - 1]!.total;
    return total === null ? <span className="muted">—</span> : <span className="rc-cell"><Five value={five} /><small>{total}</small></span>;
  };
  return (
    <div className="rc">
      <div className="rc-bar">
        <QuarterChips value={quarter} onChange={setQuarter} language={language} year />
        <label className="rc-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t(language, 'O‘quvchi', 'Ученик', 'Pupil')} aria-label={t(language, 'O‘quvchini qidirish', 'Найти ученика', 'Find a pupil')} /></label>
        <button type="button" className="btn small primary" onClick={() => printCards(data, data.cards, quarter, language)}><Printer size={14} /> {t(language, 'Butun sinf tabeli / PDF', 'Табели всего класса / PDF', 'All cards / PDF')}</button>
      </div>
      <div className="journal-scroll"><table className="grade-table journal-table rc-class">
        <thead><tr><th>{t(language, 'O‘quvchi', 'Ученик', 'Pupil')}</th>{subjects.map((name) => <th key={name}>{name}</th>)}</tr></thead>
        <tbody>{cards.map((card) => (
          <tr key={card.student.id}><td><button type="button" className="rc-name" onClick={() => setOpen(card.student.id)}>{card.student.name}</button></td>{subjects.map((name) => <td key={name}>{cell(card, name)}</td>)}</tr>
        ))}</tbody>
      </table></div>
      {cards.length === 0 && <p className="muted">{t(language, 'Topilmadi.', 'Никого не нашли.', 'Nobody found.')}</p>}
      {opened && <Modal wide title={opened.student.name} onClose={() => setOpen('')}><ReportCardView data={data} card={opened} language={language} /></Modal>}
    </div>
  );
}

/** The director: choose a class, then its cards. */
export function SchoolReportCards({ school, language }: { school: SchoolData; language: Language }) {
  const [classId, setClassId] = useState(school.classes[0]?.id ?? '');
  return (
    <section className="panel rc-panel">
      <div className="section-head"><h2><FileText size={16} /> {t(language, 'Chorak tabellari', 'Табели', 'Report cards')}</h2>
        <Select value={classId} onChange={(_event, value) => setClassId(value)} options={school.classes.map((item) => ({ value: item.id, label: t(language, `${item.name} sinf`, `${item.name} класс`, `Class ${item.name}`) }))} aria-label={t(language, 'Sinf', 'Класс', 'Class')} style={{ width: 150 }} />
      </div>
      {classId && <ClassReportCards key={classId} classId={classId} language={language} />}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Printing                                                             */
/* ------------------------------------------------------------------ */
const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export function printCards(data: CardData, cards: Card[], picked: number, language: Language): void {
  const win = window.open('', '_blank');
  if (!win) return;
  const quarter = picked === 5 ? data.current : picked;
  const both = (total: number | null, five: number | null) => (total === null ? '' : `${total} <b>(${five})</b>`);
  const page = (card: Card) => {
    const points = card.scale === 100;
    const rows = sorted(card, language).filter((item) => item.hours > 0 || item.quarters.some(hasAnything));
    return `<section><p class="school">${esc(data.school)}</p><h1>${t(language, 'O‘quvchining baholar tabeli', 'Табель успеваемости ученика', 'Pupil’s report card')}</h1>
<p class="year">${t(language, `${data.year}–${data.year + 1} o‘quv yili`, `${data.year}–${data.year + 1} учебный год`, `School year ${data.year}–${data.year + 1}`)}</p>
<p class="who"><span>${t(language, 'O‘quvchi', 'Ученик', 'Pupil')}: <b>${esc(card.student.name)}</b></span><span>${t(language, 'Sinf', 'Класс', 'Class')}: <b>${esc(card.className)}</b></span></p>
<table><thead><tr><th rowspan="2" class="l">${t(language, 'Fan', 'Предмет', 'Subject')}</th>${points ? `<th colspan="3">${quarterLabel(language, quarter)}</th>` : ''}<th colspan="4">${t(language, 'Choraklar', 'Четверти', 'Quarters')}</th><th rowspan="2">${t(language, 'Yil', 'Год', 'Year')}</th></tr>
<tr>${points ? `<th>${t(language, 'Baholar', 'Оценки', 'Marks')}<i>10</i></th><th>${t(language, 'BSB', 'БСБ', 'Chapter')}<i>50</i></th><th>${t(language, 'ChSB', 'ЧСБ', 'Final')}<i>40</i></th>` : ''}${ROMAN.map((name) => `<th>${name}</th>`).join('')}</tr></thead>
<tbody>${rows.map((item) => { const now = item.quarters[quarter - 1]!; return `<tr><td class="l">${esc(lessonSubjectName(item.subject, language))}</td>${points ? [now.formative, now.bsb, now.chsb].map((value) => `<td>${value === null ? '' : num(value)}</td>`).join('') : ''}${item.quarters.map((row) => `<td>${points ? both(row.total, row.five) : row.formative === null ? '' : num(row.formative)}</td>`).join('')}<td>${item.quarters[3]!.total === null && points ? '' : points ? both(item.year?.total ?? null, item.year?.five ?? null) : num(average(item.quarters.map((row) => row.formative)))}</td></tr>`; }).join('')}
<tr class="miss"><td class="l">${t(language, 'Qoldirilgan darslar (sababli)', 'Пропущено уроков (уважительных)', 'Missed lessons (excused)')}</td>${points ? '<td colspan="3"></td>' : ''}${card.missed.map((item) => `<td>${item.quarter > data.current ? '' : `${item.absent + item.excused} (${item.excused})`}</td>`).join('')}<td>${card.missed.reduce((sum, item) => sum + item.absent + item.excused, 0)} (${card.missed.reduce((sum, item) => sum + item.excused, 0)})</td></tr></tbody></table>
${points ? `<p class="rule">${t(language, '100 ball: baholar 10, BSB 50, ChSB 40. 86–100 — «5», 66–85 — «4», 30–65 — «3», 0–29 — «2».', '100 баллов: оценки 10, БСБ 50, ЧСБ 40. 86–100 — «5», 66–85 — «4», 30–65 — «3», 0–29 — «2».', '100 points: marks 10, chapter tests 50, final test 40. 86–100 = 5, 66–85 = 4, 30–65 = 3, 0–29 = 2.')}</p>` : ''}
<div class="sign"><span>${t(language, 'Sinf rahbari', 'Классный руководитель', 'Class teacher')}: ____________ ${esc(card.homeroom)}</span><span>${t(language, 'Direktor', 'Директор', 'Director')}: ____________</span><span>${t(language, 'Ota-ona', 'Родитель', 'Parent')}: ____________</span></div></section>`;
  };
  win.document.open();
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(`${t(language, 'Tabel', 'Табель', 'Report card')} ${cards.length === 1 ? cards[0]!.student.name : cards[0]!.className} ${data.year}-${data.year + 1}`)}</title><meta name="viewport" content="width=device-width, initial-scale=1"><style>
@page{size:A4;margin:14mm}*{box-sizing:border-box}body{margin:0;padding:16px;font:13px/1.4 "Segoe UI",Roboto,Arial,sans-serif;color:#111;background:#fff}
button{font:inherit;padding:8px 16px;border-radius:999px;border:0;background:#7A5A22;color:#fff;cursor:pointer;margin-bottom:12px}
section{max-width:760px;margin:0 auto}section+section{break-before:page;margin-top:32px}h1{font-size:20px;text-align:center;margin:4px 0}.school,.year{text-align:center;margin:0}.school{font-weight:600}
.who{display:flex;justify-content:space-between;gap:12px;margin:16px 0 8px;font-size:15px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #888;padding:5px 6px;text-align:center}th{background:#f3efe6;font-weight:600}th i{display:block;font-style:normal;font-weight:400;font-size:11px;color:#555}.l{text-align:left}.miss td{color:#444}
.rule{font-size:11px;color:#444}.sign{display:flex;flex-wrap:wrap;justify-content:space-between;gap:18px 24px;margin-top:28px}
@media print{button{display:none}body{padding:0}section+section{margin-top:0}th{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body><button onclick="window.print()">${t(language, 'Chop etish / PDF', 'Печать / PDF', 'Print / PDF')}</button>${cards.map(page).join('')}<script>setTimeout(function(){window.print()},400)</script></body></html>`);
  win.document.close();
}
