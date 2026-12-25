import './report-card.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { ListChecks, Plus, Trash2 } from 'lucide-react';
import type { Language, SchoolData } from './school-data';
import { friendlyError } from './errors';
import { LoadingBlock } from './ui/loading';
import { Modal } from './ui/modal';
import { Select } from './ui/select';
import { lessonSubjectName } from './today';
import { QuarterChips, quarterLabel, workName } from './report-card';

/*
 * «БСБ и ЧСБ» of the subject teacher: set the works of the quarter, type the points like in a paper
 * list (Enter goes to the next pupil, a column from Excel can be pasted), and the quarter mark counts itself.
 */
const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

type Work = { id: string; kind: 'bsb' | 'chsb'; number: number; title: string; max: number };
type Points = { workId: string; points: number | null; absent: boolean; retake: string };
type Pupil = { id: string; name: string; formative: number | null; marks: number; bsb: number | null; chsb: number | null; total: number | null; five: number | null; sofar: number | null; points: Points[] };
type Data = { subject: string; subjects: string[]; quarter: number; current: number; quarters: Array<{ start: string; end: string }>; grade: number; planned: number; hours: number; works: Work[]; students: Pupil[] };

const ABSENT = /^(н|нб|n|nb|ab|a)$/i;
const num = (value: number | null) => (value === null ? '—' : String(value).replace('.', ','));

export function SummativePoints({ school, language }: { school: SchoolData; language: Language }) {
  const [classId, setClassId] = useState(school.classes[0]?.id ?? '');
  const [subject, setSubject] = useState('');
  const [quarter, setQuarter] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ kind: Work['kind']; number: number; work?: Work } | null>(null);
  const [retake, setRetake] = useState<{ work: Work; pupil: Pupil } | null>(null);
  const picked = useRef(false);
  const tried = useRef(new Set<string>());
  const table = useRef<HTMLTableElement>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    if (!classId) return;
    const ticket = ++asked.current;
    try {
      const query = new URLSearchParams({ ...(subject ? { subject } : {}), ...(quarter ? { quarter: String(quarter) } : {}) });
      const next = await customFetch<Data>(`/api/classes/${classId}/summative?${query}`, { method: 'GET' });
      if (ticket !== asked.current) return;
      tried.current.add(classId);
      // Opens on the first class where the teacher has a subject.
      if (!picked.current && !next.subject) { const other = school.classes.find((item) => !tried.current.has(item.id)); if (other) { setClassId(other.id); return; } }
      setData(next);
    } catch (requestError) {
      if (ticket === asked.current) setError(friendlyError(requestError, language));
    }
  }, [classId, subject, quarter, language, school.classes]);
  useEffect(() => { setError(''); void load(); }, [load]);
  const move = (change: () => void) => {
    if (Object.keys(draft).length && !window.confirm(t(language, 'Saqlanmagan ballar bor. Saqlamasdan o‘tilsinmi?', 'Есть несохранённые баллы. Перейти без сохранения?', 'Some points are not saved. Leave anyway?'))) return;
    setDraft({}); setSaved(''); setData(null); change();
  };

  const stored = useMemo(() => new Map<string, Points>((data?.students ?? []).flatMap((pupil) => pupil.points.map((item) => [`${item.workId}:${pupil.id}`, item] as const))), [data]);
  const shown = (key: string) => { const item = stored.get(key); return item ? (item.absent ? t(language, 'n', 'н', 'n') : item.points === null ? '' : String(item.points)) : ''; };
  const wrong = (work: Work, value: string) => value !== '' && !ABSENT.test(value) && !(/^\d{1,3}$/.test(value) && Number(value) <= work.max);
  const change = (key: string, value: string) => setDraft((current) => { const next = { ...current }; if (value === shown(key)) delete next[key]; else next[key] = value; return next; });
  const changed = Object.keys(draft).length;
  const bad = (data?.works ?? []).some((work) => (data?.students ?? []).some((pupil) => wrong(work, draft[`${work.id}:${pupil.id}`] ?? '')));

  async function save() {
    if (!data || !changed || bad) return;
    setBusy(true); setError('');
    try {
      for (const work of data.works) {
        const points = data.students.filter((pupil) => `${work.id}:${pupil.id}` in draft).map((pupil) => {
          const value = draft[`${work.id}:${pupil.id}`]!;
          return { studentId: pupil.id, absent: ABSENT.test(value), points: value === '' || ABSENT.test(value) ? null : Number(value) };
        });
        if (points.length) await customFetch(`/api/classes/${classId}/summative/works/${work.id}/points`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points }) });
      }
      setDraft({});
      await load();
      setSaved(t(language, '✓ Saqlandi. O‘quvchi va ota-onaga xabar bordi.', '✓ Сохранено. Ученики и родители получили уведомление.', '✓ Saved. Pupils and parents were told.'));
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }
  const focusCell = (row: number, column: number) => table.current?.querySelector<HTMLInputElement>(`input[data-cell="${row}:${column}"]`)?.focus();
  function paste(event: React.ClipboardEvent, row: number, column: number) {
    const lines = event.clipboardData.getData('text').replace(/\r/g, '').replace(/\n+$/, '').split('\n');
    if (lines.length === 1 && !lines[0]!.includes('\t')) return;
    event.preventDefault();
    lines.forEach((line, down) => line.split('\t').forEach((value, right) => {
      const pupil = data?.students[row + down]; const work = data?.works[column + right];
      if (pupil && work) change(`${work.id}:${pupil.id}`, value.trim());
    }));
  }

  if (!school.classes.length) return null;
  const used = new Set((data?.works ?? []).filter((work) => work.kind === 'bsb').map((work) => work.number));
  const nextBsb = [1, 2, 3].find((number) => !used.has(number));
  const future = Boolean(data && data.quarter > data.current);
  return (
    <section className="panel rc-panel">
      <div className="section-head">
        <h2><ListChecks size={16} /> {t(language, 'BSB va ChSB ballari', 'Баллы БСБ и ЧСБ', 'Chapter and final tests')}</h2>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {school.classes.length > 1 && <Select value={classId} onChange={(_event, value) => move(() => { picked.current = true; setClassId(value); setSubject(''); })} options={school.classes.map((item) => ({ value: item.id, label: t(language, `${item.name} sinf`, `${item.name} класс`, `Class ${item.name}`) }))} aria-label={t(language, 'Sinf', 'Класс', 'Class')} style={{ width: 150 }} />}
          {data && data.subjects.length > 0 && <Select value={data.subject} onChange={(_event, value) => move(() => setSubject(value))} options={data.subjects.map((value) => ({ value, label: lessonSubjectName(value, language) }))} aria-label={t(language, 'Fan', 'Предмет', 'Subject')} style={{ width: 170 }} />}
        </div>
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      {!data ? !error && <LoadingBlock language={language} kind="inline" /> : !data.subject ? (
        <p className="muted">{t(language, 'Bu sinfda sizning darsingiz jadvalda yo‘q.', 'В расписании этого класса нет ваших уроков.', 'You have no lessons in this class’s timetable.')}</p>
      ) : data.grade < 5 ? (
        <p className="muted">{t(language, '100 ballik tizim 5–11-sinflar uchun. 1–4-sinflar tabeliga jurnal baholari o‘tadi.', '100-балльная система действует для 5–11 классов. В табель 1–4 классов идут оценки из журнала.', 'The 100-point system is for grades 5–11.')}</p>
      ) : (
        <div className="rc">
          <div className="rc-bar"><QuarterChips value={data.quarter} onChange={(value) => move(() => setQuarter(value))} language={language} /></div>
          {future ? <p className="muted">{t(language, 'Bu chorak hali boshlanmagan.', 'Эта четверть ещё не началась.', 'This quarter has not started yet.')}</p> : <>
            <p className="muted rc-hint">{t(language,
              `Reja: ${data.planned} ta BSB (birga 50 ball) va 1 ta ChSB (40 ball). Yana 10 ball — jurnal baholaridan, o‘zi hisoblanadi.`,
              `По плану: БСБ — ${data.planned} (вместе 50 баллов) и одна ЧСБ (40 баллов). Ещё 10 баллов считаются сами из оценок журнала.`,
              `Plan: ${data.planned} chapter test(s), 50 points together, and one final test, 40 points. The other 10 come from the journal by themselves.`)}</p>
            <div className="sm-works">
              {nextBsb && <button type="button" className={`btn small ${used.size < data.planned ? 'primary' : ''}`} onClick={() => setEditing({ kind: 'bsb', number: nextBsb })}><Plus size={14} /> {workName(language, 'bsb', nextBsb)}</button>}
              {!data.works.some((work) => work.kind === 'chsb') && <button type="button" className="btn small" onClick={() => setEditing({ kind: 'chsb', number: 1 })}><Plus size={14} /> {workName(language, 'chsb', 1)}</button>}
            </div>
            {saved && !changed && <div className="notice school-inline-success" role="status">{saved}</div>}
            {data.students.length === 0 ? <p className="muted">{t(language, 'Sinfda hali o‘quvchi yo‘q.', 'В классе пока нет учеников.', 'No pupils in this class yet.')}</p> : <>
              {data.works.length > 0 && <p className="muted rc-hint">{t(language, 'Ballni yozing. Yozmagan bo‘lsa — «n». Enter — keyingi o‘quvchi. Excel ustunini ham qo‘yish mumkin.', 'Впишите балл. Не писал работу — «н». Enter — следующий ученик. Можно вставить столбец из Excel.', 'Type the points, «n» for absent. Enter goes to the next pupil. A column from Excel can be pasted.')}</p>}
              <div className="journal-scroll"><table className="grade-table journal-table sm-table" ref={table}>
                <thead><tr><th>{t(language, 'O‘quvchi', 'Ученик', 'Pupil')}</th><th>{t(language, 'Baholar', 'Оценки', 'Marks')}<small>/ 10</small></th>
                  {data.works.map((work) => <th key={work.id}><button type="button" title={work.title || undefined} onClick={() => setEditing({ kind: work.kind, number: work.number, work })}>{workName(language, work.kind, work.number)}</button><small>/ {work.max}</small></th>)}
                  <th>{t(language, 'Jami', 'Всего', 'Total')}<small>/ 100</small></th><th>{t(language, 'Baho', 'Оценка', 'Mark')}</th></tr></thead>
                <tbody>{data.students.map((pupil, row) => (
                  <tr key={pupil.id}><td><b>{pupil.name}</b></td>
                    <td title={t(language, `${pupil.marks} ta baho`, `Оценок: ${pupil.marks}`, `Marks: ${pupil.marks}`)}>{num(pupil.formative)}</td>
                    {data.works.map((work, column) => {
                      const key = `${work.id}:${pupil.id}`;
                      const value = draft[key] ?? shown(key);
                      const item = stored.get(key);
                      const again = !(key in draft) && item && (item.absent || (item.points !== null && item.points * 100 < work.max * 30));
                      return <td key={work.id}><input data-cell={`${row}:${column}`} value={value} inputMode="numeric" autoComplete="off" maxLength={3} aria-label={`${pupil.name}: ${workName(language, work.kind, work.number)}`} aria-invalid={wrong(work, value)} className={`${key in draft ? 'changed' : ''} ${wrong(work, value) ? 'wrong' : ''}`}
                        onChange={(event) => change(key, event.target.value.trim())} onFocus={(event) => event.target.select()} onPaste={(event) => paste(event, row, column)}
                        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === 'ArrowDown') { event.preventDefault(); focusCell(row + 1, column); } if (event.key === 'ArrowUp') { event.preventDefault(); focusCell(row - 1, column); } }} />
                        {again ? <button type="button" className="sm-retake" onClick={() => setRetake({ work, pupil })}>{t(language, 'Qayta topshirish', 'Пересдача', 'Retake')}</button> : item?.retake ? <small className="muted">{t(language, 'qayta', 'пересдал', 'retaken')}</small> : null}</td>;
                    })}
                    <td><b>{num(pupil.total)}</b></td><td>{pupil.five !== null ? <span className={`grade-mark m${pupil.five}`}>{pupil.five}</span> : '—'}</td></tr>
                ))}</tbody>
              </table></div>
              {bad && <div className="notice" role="alert">{t(language, 'Qizil kataklar: ball maksimumdan katta yoki son emas.', 'Красные клетки: балл больше максимума или это не число.', 'Red cells: more than the maximum or not a number.')}</div>}
              {changed > 0 && <div className="sm-save"><button type="button" className="btn" disabled={busy} onClick={() => setDraft({})}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button><button type="button" className="btn primary" disabled={busy || bad} onClick={() => void save()}>{t(language, 'Saqlash', 'Сохранить', 'Save')} ({changed})</button></div>}
            </>}
          </>}
        </div>
      )}
      {editing && data && <WorkForm key={`${editing.kind}:${editing.number}`} classId={classId} data={data} editing={editing} language={language} onClose={() => setEditing(null)} onDone={() => { setEditing(null); void load(); }} />}
      {retake && <RetakeForm classId={classId} {...retake} language={language} onClose={() => setRetake(null)} onDone={() => { setRetake(null); void load(); }} />}
    </section>
  );
}

function WorkForm({ classId, data, editing, language, onClose, onDone }: { classId: string; data: Data; editing: { kind: Work['kind']; number: number; work?: Work }; language: Language; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(editing.work?.title ?? '');
  const [max, setMax] = useState(String(editing.work?.max ?? (editing.kind === 'chsb' ? 40 : [50, 25, 20][data.planned - 1] ?? 25)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const has = editing.work ? data.students.filter((pupil) => pupil.points.some((item) => item.workId === editing.work!.id && (item.points !== null || item.absent))).length : 0;
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); onDone(); } catch (requestError) { setError(friendlyError(requestError, language)); setBusy(false); }
  }
  const save = () => run(() => customFetch(`/api/classes/${classId}/summative/works`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subject: data.subject, quarter: data.quarter, kind: editing.kind, number: editing.number, title: title.trim(), max: Number(max) }) }));
  const remove = () => {
    if (has && !window.confirm(t(language, `${has} ta o‘quvchining bali ham o‘chadi. O‘chirilsinmi?`, `Вместе с работой удалятся баллы учеников: ${has}. Удалить?`, `The points of ${has} pupils will be deleted too. Delete?`))) return;
    void run(() => customFetch(`/api/classes/${classId}/summative/works/${editing.work!.id}`, { method: 'DELETE' }));
  };
  const fine = /^\d{1,3}$/.test(max) && Number(max) >= 5 && Number(max) <= 100;
  return (
    <Modal title={`${workName(language, editing.kind, editing.number)} · ${quarterLabel(language, data.quarter)}`} onClose={onClose} footer={<>
      {editing.work && <button type="button" className="btn" disabled={busy} onClick={remove}><Trash2 size={14} /> {t(language, 'O‘chirish', 'Удалить', 'Delete')}</button>}
      <button type="button" className="btn primary" disabled={busy || !fine} onClick={() => void save()}>{t(language, 'Saqlash', 'Сохранить', 'Save')}</button>
    </>}>
      <div className="sm-form">
        <label>{t(language, 'Mavzu yoki bob (ixtiyoriy)', 'Тема или глава (по желанию)', 'Topic or chapter (optional)')}<input className="input" value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>{t(language, 'Eng ko‘p ball (5–100)', 'Максимум баллов (5–100)', 'Most points (5–100)')}<input className="input" inputMode="numeric" value={max} maxLength={3} onChange={(event) => setMax(event.target.value.trim())} /></label>
        <p className="muted">{editing.kind === 'chsb'
          ? t(language, 'Ball avtomatik 40 ballga o‘tkaziladi.', 'Балл сам переводится в 40-балльную часть.', 'It is scaled to 40 points by itself.')
          : t(language, 'Chorakdagi barcha BSB birga 50 ballga o‘tkaziladi.', 'Все БСБ четверти вместе сами переводятся в 50 баллов.', 'All chapter tests together are scaled to 50 points.')}</p>
        {error && <div className="notice" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}

function RetakeForm({ classId, work, pupil, language, onClose, onDone }: { classId: string; work: Work; pupil: Pupil; language: Language; onClose: () => void; onDone: () => void }) {
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState<'valid' | 'invalid'>('valid');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cap = Math.floor((work.max * 65) / 100);
  const fine = /^\d{1,3}$/.test(points) && Number(points) <= work.max;
  async function save() {
    setBusy(true); setError('');
    try {
      await customFetch(`/api/classes/${classId}/summative/works/${work.id}/points`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ points: [{ studentId: pupil.id, points: Number(points), retake: reason }] }) });
      onDone();
    } catch (requestError) { setError(friendlyError(requestError, language)); setBusy(false); }
  }
  return (
    <Modal title={`${t(language, 'Qayta topshirish', 'Пересдача', 'Retake')} · ${pupil.name}`} onClose={onClose} footer={<button type="button" className="btn primary" disabled={busy || !fine} onClick={() => void save()}>{t(language, 'Saqlash', 'Сохранить', 'Save')}</button>}>
      <div className="sm-form">
        <label>{t(language, `Ball (${work.max} gacha)`, `Балл (до ${work.max})`, `Points (up to ${work.max})`)}<input className="input" inputMode="numeric" value={points} maxLength={3} onChange={(event) => setPoints(event.target.value.trim())} /></label>
        <label className="sm-choice"><input type="radio" name="retake" checked={reason === 'valid'} onChange={() => setReason('valid')} /> {t(language, 'Sababli qoldirgan (kasallik, musobaqa)', 'Пропуск по уважительной причине (болезнь, соревнование)', 'Excused absence (illness, competition)')}</label>
        <label className="sm-choice"><input type="radio" name="retake" checked={reason === 'invalid'} onChange={() => setReason('invalid')} /> {t(language, 'Sababsiz yoki 30% dan kam', 'Без уважительной причины или меньше 30%', 'No good reason, or under 30%')}</label>
        {reason === 'invalid' && <p className="muted">{t(language, `Qoida bo‘yicha eng ko‘pi 65%: ${cap} ball.`, `По правилам не больше 65%: ${cap}.`, `At most 65% by the rules: ${cap}.`)}{fine && Number(points) > cap ? ` ${t(language, `${cap} yoziladi.`, `Запишется ${cap}.`, `${cap} will be saved.`)}` : ''}</p>}
        {error && <div className="notice" role="alert">{error}</div>}
      </div>
    </Modal>
  );
}
