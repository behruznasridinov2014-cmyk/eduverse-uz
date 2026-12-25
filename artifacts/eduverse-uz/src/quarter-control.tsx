import './report-card.css';
import './ecosystem.css';
import { useEffect, useMemo, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { BellRing, Check, CheckCircle2, ClipboardCheck } from 'lucide-react';
import type { Language } from './school-data';
import { friendlyError } from './errors';
import { LoadingBlock } from './ui/loading';
import { Select } from './ui/select';
import { lessonSubjectName } from './today';
import { QuarterChips } from './report-card';

/** «Контроль четверти»: what is not filled in yet, by class and subject, and a reminder to the teacher in one tap. */
const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
type Row = { classId: string; className: string; subject: string; teacher: string; planned: number; bsb: number; chsb: boolean; missing: number; fewMarks: number; pupils: number; closed: number; optional: boolean; ready: boolean; average: number | null; quality: number | null };
type Data = { quarter: number; current: number; quarters: Array<{ start: string; end: string }>; rows: Row[] };

export function QuarterControl({ schoolId, language }: { schoolId: string; language: Language }) {
  const [quarter, setQuarter] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [klass, setKlass] = useState('');
  const [all, setAll] = useState(false);
  const [told, setTold] = useState<Set<string>>(new Set());
  useEffect(() => {
    let alive = true; setData(null); setError('');
    customFetch<Data>(`/api/schools/${schoolId}/quarter-control${quarter ? `?quarter=${quarter}` : ''}`, { method: 'GET' }).then((value) => { if (alive) setData(value); }).catch((requestError) => { if (alive) setError(friendlyError(requestError, language)); });
    return () => { alive = false; };
  }, [schoolId, quarter, language]);
  const classes = useMemo(() => [...new Map((data?.rows ?? []).map((row) => [row.classId, row.className]))], [data]);
  const inClass = (data?.rows ?? []).filter((row) => !klass || row.classId === klass);
  const ready = inClass.filter((row) => row.ready).length;
  const rows = inClass.filter((row) => all || !row.ready);
  async function remind(row: Row) {
    setError('');
    try {
      await customFetch(`/api/schools/${schoolId}/quarter-control/remind`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ classId: row.classId, subject: row.subject, quarter: data!.quarter }) });
      setTold((current) => new Set(current).add(`${data!.quarter}:${row.classId}:${row.subject}`));
    } catch (requestError) { setError(friendlyError(requestError, language)); }
  }
  return (
    <section className="panel rc-panel">
      <div className="section-head"><h2><ClipboardCheck size={16} /> {t(language, 'Chorak nazorati', 'Контроль четверти', 'Quarter control')}</h2>
        {classes.length > 1 && <Select value={klass} onChange={(_event, value) => setKlass(value)} options={[{ value: '', label: t(language, 'Barcha sinflar', 'Все классы', 'All classes') }, ...classes.map(([value, label]) => ({ value, label }))]} aria-label={t(language, 'Sinf', 'Класс', 'Class')} style={{ width: 150 }} />}
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      {!data ? !error && <LoadingBlock language={language} kind="inline" /> : (
        <div className="rc">
          <div className="rc-bar"><QuarterChips value={data.quarter} onChange={setQuarter} language={language} />{inClass.length > 0 && <label className="sm-choice"><input type="checkbox" checked={all} onChange={(event) => setAll(event.target.checked)} /> {t(language, 'Tayyorlarini ham ko‘rsatish', 'Показать и готовые', 'Show ready ones too')}</label>}</div>
          {data.quarter > data.current ? <p className="muted">{t(language, 'Bu chorak hali boshlanmagan.', 'Эта четверть ещё не началась.', 'This quarter has not started yet.')}</p>
            : inClass.length === 0 ? <p className="muted">{t(language, '5–11-sinflarda jadval yoki o‘quvchi hali yo‘q.', 'В 5–11 классах пока нет расписания или учеников.', 'No timetable or pupils in grades 5–11 yet.')}</p> : <>
              <p className="rc-hint"><b>{t(language, `Tayyor: ${ready} / ${inClass.length}`, `Готово: ${ready} из ${inClass.length}`, `Ready: ${ready} of ${inClass.length}`)}</b> <span className="muted">{t(language, '— sinf va fan bo‘yicha.', '— по классам и предметам.', '— by class and subject.')}</span></p>
              {rows.length === 0 && <p className="muted eco-empty"><CheckCircle2 size={15} /> {t(language, 'Hammasi to‘ldirilgan. Tabelni chop etish mumkin.', 'Всё заполнено. Табели можно печатать.', 'All filled in. The cards can be printed.')}</p>}
              <div>{rows.map((row) => {
                const key = `${data.quarter}:${row.classId}:${row.subject}`;
                return (
                  <div className="qc-row" key={key}>
                    <div><span><b>{row.className} · {lessonSubjectName(row.subject, language)}</b> <span className="muted">{row.teacher || t(language, 'o‘qituvchi yo‘q', 'нет учителя', 'no teacher')}</span></span>
                      <span className="qc-issues">
                        {row.ready && <span className="tag green"><Check size={12} /> {row.optional ? t(language, 'yarim yillik fan', 'оценка за полугодие', 'marked twice a year') : t(language, 'tayyor', 'готово', 'ready')}</span>}
                        {!row.optional && row.bsb < row.planned && <span className="tag gold">{t(language, `BSB: ${row.bsb} / ${row.planned}`, `БСБ: ${row.bsb} из ${row.planned}`, `Chapter tests: ${row.bsb} of ${row.planned}`)}</span>}
                        {!row.optional && !row.chsb && <span className="tag gold">{t(language, 'ChSB yo‘q', 'нет ЧСБ', 'no final test')}</span>}
                        {row.missing > 0 && <span className="tag red">{t(language, `ball yo‘q: ${row.missing}`, `нет баллов: ${row.missing}`, `points missing: ${row.missing}`)}</span>}
                        {row.fewMarks > 0 && <span className="tag">{t(language, `4 tadan kam baho: ${row.fewMarks} o‘quvchi`, `меньше 4 оценок у учеников: ${row.fewMarks}`, `under 4 marks: ${row.fewMarks} pupils`)}</span>}
                        {row.average !== null && <span className="tag blue">{t(language, `o‘rtacha ${row.average}, 4 va 5: ${row.quality}%`, `средний балл ${row.average}, на 4 и 5: ${row.quality}%`, `average ${row.average}, 4s and 5s: ${row.quality}%`)}</span>}
                      </span></div>
                    {!row.ready && row.teacher && (told.has(key) ? <span className="tag green"><Check size={12} /> {t(language, 'Eslatildi', 'Напомнили', 'Reminded')}</span>
                      : <button type="button" className="btn small" onClick={() => void remind(row)}><BellRing size={14} /> {t(language, 'Eslatish', 'Напомнить', 'Remind')}</button>)}
                  </div>
                );
              })}</div>
            </>}
        </div>
      )}
    </section>
  );
}
