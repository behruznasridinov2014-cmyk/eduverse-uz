import { useCallback, useEffect, useMemo, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { CalendarCheck2, Check, KeyRound, Lightbulb, Plus, Undo2, UserPlus, Users } from 'lucide-react';
import type { Language } from './school-data';
import { friendlyError } from './errors';
import { Select } from './ui/select';
import { DateField } from './ui/date-field';
import { subjectLabel } from './ui/config';
import { CredentialCard } from './ui/credentials';
import { ClassReportCards } from './report-card';
import { AbsenceInbox } from './absence-notice';
import './class-setup.css';

/*
 * «Sinf rahbari» — the class teacher's corner on «Мой класс» (shown only to the class teacher):
 * parents of the class (add, login, new password), pupils' new passwords, excused absences.
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

type Parent = { id: string; name: string; login: string; phone: string | null };
type Pupil = { id: string; name: string; login: string; parents: Parent[] };
type Absence = { studentId: string; date: string; subject: string; status: 'absent' | 'excused'; note: string };
type HomeClass = { id: string; name: string; pupils: Pupil[]; absences: Absence[] };
type Card = { name: string; login: string; password: string };

const REASONS: Array<[string, string, string]> = [
  ['Kasallik', 'Болезнь', 'Illness'],
  ['Oilaviy sabab', 'Семейные обстоятельства', 'Family reasons'],
  ['Shifokor ma’lumotnomasi', 'Справка врача', 'Doctor’s note'],
  ['Musobaqa / olimpiada', 'Соревнование / олимпиада', 'Competition'],
];
const dayText = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const todayIso = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const json = (body: unknown) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function HomeroomPanel({ language }: { language: Language }) {
  const [classes, setClasses] = useState<HomeClass[] | null>(null);
  const [active, setActive] = useState('');
  const load = useCallback(() => {
    void customFetch<{ classes: HomeClass[] }>('/api/me/homeroom', { method: 'GET' })
      .then((data) => { setClasses(data.classes); setActive((current) => current || data.classes[0]?.id || ''); })
      .catch(() => setClasses([]));
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!classes || classes.length === 0) return null;
  const klass = classes.find((item) => item.id === active) ?? classes[0]!;
  return (
    <section className="panel cw-panel hr-panel">
      <div className="cw-list-head">
        <div>
          <h2><Users size={17} /> {t(language, `Sinf rahbari: ${klass.name}`, `Классный руководитель: ${klass.name}`, `Class teacher: ${klass.name}`)}</h2>
          <p className="muted cw-sub">{t(language, 'Ota-onalar, loginlar va sababli qoldirishlar — faqat sizning sinfingiz.', 'Родители, логины и уважительные пропуски — только ваш класс.', 'Parents, logins and excused absences of your class.')}</p>
        </div>
        {classes.length > 1 && (
          <div className="cw-letters">{classes.map((item) => <button type="button" key={item.id} className={`cw-pick ${item.id === klass.id ? 'on' : ''}`} onClick={() => setActive(item.id)}>{item.name}</button>)}</div>
        )}
      </div>
      <HomeroomBody key={klass.id} klass={klass} language={language} reload={load} />
    </section>
  );
}

function HomeroomBody({ klass, language, reload }: { klass: HomeClass; language: Language; reload: () => void }) {
  const [tab, setTab] = useState<'people' | 'absences' | 'cards'>('people');
  const waiting = klass.absences.filter((item) => item.status === 'absent').length;
  return (
    <>
      <AbsenceInbox language={language} classId={klass.id} onAnswered={reload} />
      <div className="cw-segment cw-segment-3" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'people'} className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>{t(language, 'O‘quvchi va ota-ona', 'Ученики и родители', 'Pupils and parents')}</button>
        <button type="button" role="tab" aria-selected={tab === 'absences'} className={tab === 'absences' ? 'on' : ''} onClick={() => setTab('absences')}>{t(language, 'Qoldirishlar', 'Пропуски', 'Absences')}{waiting > 0 && <span className="cw-count">{waiting}</span>}</button>
        <button type="button" role="tab" aria-selected={tab === 'cards'} className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>{t(language, 'Tabellar', 'Табели', 'Report cards')}</button>
      </div>
      {tab === 'people' ? <People klass={klass} language={language} reload={reload} /> : tab === 'cards' ? <ClassReportCards classId={klass.id} language={language} /> : <Absences klass={klass} language={language} reload={reload} />}
    </>
  );
}

function People({ klass, language, reload }: { klass: HomeClass; language: Language; reload: () => void }) {
  const [adding, setAdding] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [card, setCard] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const noParent = klass.pupils.filter((pupil) => pupil.parents.length === 0).length;

  async function addParent(studentId: string) {
    setBusy(true); setError(''); setMessage(''); setCard(null);
    try {
      const result = await customFetch<{ created?: Card; linked?: { name: string; login: string } }>(`/api/me/homeroom/${klass.id}/parents`, { method: 'POST', ...json({ studentId, name: name.trim(), phone: phone.trim() || undefined }) });
      if (result.created) setCard(result.created);
      if (result.linked) setMessage(t(language, `${result.linked.name} maktabda bor edi — farzandiga bog‘landi. Login: ${result.linked.login}`, `${result.linked.name} уже был в школе — привязан к ребёнку. Логин: ${result.linked.login}`, `${result.linked.name} was already in the school and is now linked. Login: ${result.linked.login}`));
      setAdding(''); setName(''); setPhone('');
      reload();
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }

  async function newPassword(userId: string, who: string) {
    if (!window.confirm(t(language, `${who} uchun yangi bir martalik parol berilsinmi? Eskisi ishlamaydi.`, `Выдать новый одноразовый пароль: ${who}? Старый перестанет работать.`, `Give ${who} a new one-time password? The old one stops working.`))) return;
    setError(''); setMessage(''); setCard(null);
    try {
      setCard(await customFetch<Card>(`/api/me/homeroom/${klass.id}/reset-password`, { method: 'POST', ...json({ userId }) }));
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    }
  }

  return (
    <div className="cw-step">
      <div className="cw-hint"><Lightbulb size={16} /><span>{noParent > 0
        ? t(language, `${noParent} ta o‘quvchining ota-onasi hali yo‘q. «Ota-ona qo‘shish» — login darhol beriladi.`, `У ${noParent} учеников ещё нет родителя. «Добавить родителя» — логин выдаётся сразу.`, `${noParent} pupils have no parent yet. «Add a parent» gives a login at once.`)
        : t(language, 'Parolni unutganlarga — «Yangi parol». Odam birinchi kirishda o‘z parolini qo‘yadi.', 'Забыли пароль — «Новый пароль». При входе человек поставит свой.', 'Forgot a password? «New password»; they set their own at sign-in.')}</span></div>
      {card && (
        <div className="cw-created">
          <CredentialCard person={card} language={language} />
          <small className="muted">{t(language, 'Parol faqat hozir ko‘rinadi. Qog‘ozga yozib yoki «Ulashish» orqali bering.', 'Пароль виден только сейчас. Перепишите или отправьте через «Поделиться».', 'The password is shown only now.')}</small>
          <button type="button" className="btn small" onClick={() => setCard(null)}>{t(language, 'Tayyor', 'Готово', 'Done')}</button>
        </div>
      )}
      {message && <div className="notice success">{message}</div>}
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="hr-list">
        {klass.pupils.map((pupil) => (
          <div key={pupil.id} className="hr-pupil">
            <div className="hr-row">
              <span className="cw-choice-text"><b>{pupil.name}</b><small>{pupil.login}</small></span>
              <button type="button" className="btn small" onClick={() => void newPassword(pupil.id, pupil.name)}><KeyRound size={13} /> {t(language, 'Yangi parol', 'Новый пароль', 'New password')}</button>
            </div>
            {pupil.parents.map((parent) => (
              <div key={parent.id} className="hr-row hr-parent">
                <span className="cw-choice-text"><b>{parent.name}</b><small>{t(language, 'Ota-ona', 'Родитель', 'Parent')} · {parent.login}{parent.phone ? ` · ${parent.phone}` : ''}</small></span>
                <button type="button" className="btn small" onClick={() => void newPassword(parent.id, parent.name)}><KeyRound size={13} /> {t(language, 'Yangi parol', 'Новый пароль', 'New password')}</button>
              </div>
            ))}
            {adding === pupil.id ? (
              <div className="cw-new-teacher">
                <input className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder={t(language, 'Ota-onaning F.I.Sh.', 'ФИО родителя', 'Parent’s full name')} autoComplete="off" />
                <input className="input" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder={t(language, 'Telefon', 'Телефон', 'Phone')} />
                <div className="cw-nav">
                  <button type="button" className="btn" onClick={() => setAdding('')}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
                  <button type="button" className="btn primary" disabled={busy || name.trim().split(/\s+/).length < 2} onClick={() => void addParent(pupil.id)}><UserPlus size={15} /> {t(language, 'Login berish', 'Выдать логин', 'Give a login')}</button>
                </div>
              </div>
            ) : (
              <button type="button" className={`btn small hr-add ${pupil.parents.length ? '' : 'primary'}`} onClick={() => { setAdding(pupil.id); setName(''); setPhone(''); }}><Plus size={13} /> {pupil.parents.length ? t(language, 'Yana ota-ona', 'Ещё родитель', 'Another parent') : t(language, 'Ota-ona qo‘shish', 'Добавить родителя', 'Add a parent')}</button>
            )}
          </div>
        ))}
        {klass.pupils.length === 0 && <p className="muted">{t(language, 'Sinfda hali o‘quvchi yo‘q — direktor qo‘shadi.', 'В классе ещё нет учеников — их добавляет директор.', 'No pupils yet; the director adds them.')}</p>}
      </div>
    </div>
  );
}

function Absences({ klass, language, reload }: { klass: HomeClass; language: Language; reload: () => void }) {
  const [open, setOpen] = useState('');
  const [reason, setReason] = useState('');
  const [ahead, setAhead] = useState(false);
  const [aheadPupil, setAheadPupil] = useState('');
  const [aheadDate, setAheadDate] = useState(todayIso());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nameOf = new Map(klass.pupils.map((pupil) => [pupil.id, pupil.name]));
  // One line per pupil and day: «Aliyev · 28.11 · 3 lessons».
  const days = useMemo(() => {
    const map = new Map<string, { studentId: string; date: string; items: Absence[] }>();
    for (const item of klass.absences) {
      const key = `${item.studentId}|${item.date}`;
      if (!map.has(key)) map.set(key, { studentId: item.studentId, date: item.date, items: [] });
      map.get(key)!.items.push(item);
    }
    return [...map.entries()].map(([key, value]) => ({ key, ...value, absent: value.items.filter((item) => item.status === 'absent').length }));
  }, [klass.absences]);

  async function excuse(studentId: string, date: string, undo = false) {
    setBusy(true); setError('');
    try {
      await customFetch(`/api/me/homeroom/${klass.id}/excuse`, { method: 'POST', ...json({ studentId, date, reason: reason.trim(), undo }) });
      setOpen(''); setReason(''); setAhead(false);
      reload();
    } catch (requestError) {
      setError(friendlyError(requestError, language));
    } finally {
      setBusy(false);
    }
  }

  const reasonPicker = (onSave: () => void) => (
    <div className="cw-new-teacher">
      <span className="cw-label">{t(language, 'Sabab', 'Причина', 'Reason')}</span>
      <div className="subject-picker">
        {REASONS.map((item) => { const value = t(language, item[0], item[1], item[2]); return <button type="button" key={item[1]} className={`chip ${reason === value ? 'on' : ''}`} onClick={() => setReason(value)}>{reason === value && <Check size={12} />} {value}</button>; })}
      </div>
      <input className="input" value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t(language, 'Yoki o‘zingiz yozing', 'Или напишите сами', 'Or type it')} />
      <div className="cw-nav">
        <button type="button" className="btn" onClick={() => { setOpen(''); setAhead(false); }}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
        <button type="button" className="btn primary" disabled={busy || reason.trim().length < 2} onClick={onSave}><Check size={15} /> {t(language, 'Sababli deb belgilash', 'Отметить уважительной', 'Mark as excused')}</button>
      </div>
    </div>
  );

  return (
    <div className="cw-step">
      <div className="cw-hint"><Lightbulb size={16} /><span>{t(language, 'Oxirgi 2 hafta. O‘qituvchi «kelmadi» belgilasa — shu yerda chiqadi. Sababli bo‘lsa, sababini yozing: hisobotda alohida ko‘rinadi.', 'Последние 2 недели. Когда учитель отмечает «нет на уроке», пропуск появляется здесь. Если причина уважительная — укажите её, в отчётах она видна отдельно.', 'Last 2 weeks. Absences marked by teachers show here; excused ones count separately.')}</span></div>
      {error && <div className="notice" role="alert">{error}</div>}
      {ahead ? (
        <div className="cw-form">
          <Select className="input" value={aheadPupil} onChange={(_event, value) => setAheadPupil(value)} options={[{ value: '', label: t(language, 'O‘quvchini tanlang', 'Выберите ученика', 'Choose a pupil') }, ...klass.pupils.map((pupil) => ({ value: pupil.id, label: pupil.name }))]} />
          <DateField className="input" type="date" value={aheadDate} onChange={(event) => setAheadDate(event.target.value)} />
          {aheadPupil && aheadDate && reasonPicker(() => void excuse(aheadPupil, aheadDate))}
        </div>
      ) : (
        <button type="button" className="btn cw-add" onClick={() => { setAhead(true); setReason(''); }}><CalendarCheck2 size={15} /> {t(language, 'Oldindan belgilash (ma’lumotnoma)', 'Отметить заранее (справка)', 'Mark in advance')}</button>
      )}
      {days.length === 0 ? <p className="muted">{t(language, 'Qoldirishlar yo‘q.', 'Пропусков нет.', 'No absences.')}</p> : (
        <div className="hr-list">
          {days.map((day) => (
            <div key={day.key} className={`hr-pupil ${day.absent ? '' : 'ok'}`}>
              <div className="hr-row">
                <span className="cw-choice-text">
                  <b>{nameOf.get(day.studentId) ?? ''} · {dayText(day.date)}</b>
                  <small>{day.items.map((item) => (item.subject ? subjectLabel(item.subject, language) : t(language, 'butun kun', 'весь день', 'whole day'))).join(', ')}</small>
                </span>
                {day.absent > 0
                  ? <button type="button" className="btn small primary" onClick={() => { setOpen(day.key); setReason(''); }}>{t(language, 'Sababli', 'Уважительная', 'Excused')}</button>
                  : <span className="hr-ok"><span className="tag green"><Check size={12} /> {day.items[0]?.note || t(language, 'Sababli', 'Уважительная', 'Excused')}</span>
                    <button type="button" className="btn small" aria-label={t(language, 'Bekor qilish', 'Отменить', 'Undo')} title={t(language, 'Bekor qilish', 'Отменить', 'Undo')} onClick={() => void excuse(day.studentId, day.date, true)}><Undo2 size={13} /></button></span>}
              </div>
              {open === day.key && reasonPicker(() => void excuse(day.studentId, day.date))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
