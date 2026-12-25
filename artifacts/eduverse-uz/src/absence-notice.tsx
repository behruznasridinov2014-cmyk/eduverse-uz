import './report-card.css';
import { useCallback, useEffect, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { CalendarX2, Check, X } from 'lucide-react';
import type { Language } from './school-data';
import { friendlyError } from './errors';
import { DateField } from './ui/date-field';

/*
 * «Ребёнка не будет»: the parent warns in advance, the class teacher accepts with one button and
 * the absence is excused at once, in every lesson of those days.
 */
const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
type Notice = { id: string; from: string; to: string; reason: string; note: string; status: 'sent' | 'accepted' | 'declined' };
type InboxNotice = Notice & { classId: string; className: string; pupil: string };
const REASONS: Array<[string, string, string, string]> = [
  ['illness', 'Kasallik', 'Болезнь', 'Illness'], ['family', 'Oilaviy sabab', 'Семейные обстоятельства', 'Family reasons'],
  ['event', 'Musobaqa / olimpiada', 'Соревнование / олимпиада', 'Competition'], ['other', 'Boshqa sabab', 'Другая причина', 'Other'],
];
const reasonText = (language: Language, key: string) => { const item = REASONS.find((row) => row[0] === key); return item ? t(language, item[1], item[2], item[3]) : ''; };
const day = (iso: string) => iso.split('-').reverse().join('.');
const span = (item: Notice) => (item.from === item.to ? day(item.from) : `${day(item.from)} – ${day(item.to)}`);
const todayIso = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
const plus = (iso: string, days: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

function Status({ value, language }: { value: Notice['status']; language: Language }) {
  return value === 'accepted' ? <span className="tag green"><Check size={12} /> {t(language, 'Sababli', 'Уважительная', 'Excused')}</span>
    : value === 'declined' ? <span className="tag red">{t(language, 'Qabul qilinmadi', 'Не принято', 'Not accepted')}</span>
    : <span className="tag gold">{t(language, 'Javob kutilmoqda', 'Ждёт ответа', 'Waiting')}</span>;
}

export function ParentAbsence({ child, language }: { child: { id: string; name: string }; language: Language }) {
  const url = `/api/me/children/${child.id}/absence-notices`;
  const [items, setItems] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(todayIso());
  const [to, setTo] = useState(todayIso());
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(() => { void customFetch<{ notices: Notice[] }>(url, { method: 'GET' }).then((data) => setItems(data.notices)).catch(() => {}); }, [url]);
  useEffect(() => { setItems([]); setOpen(false); setError(''); load(); }, [load]);
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); setOpen(false); setNote(''); setReason(''); load(); } catch (requestError) { setError(friendlyError(requestError, language)); } finally { setBusy(false); }
  }
  const send = () => run(() => customFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, reason, note: note.trim() }) }));
  return (
    <section className="panel rc-panel">
      <div className="section-head"><h2><CalendarX2 size={16} /> {t(language, 'Farzandim darsga bormaydi', 'Ребёнка не будет в школе', 'My child will be away')}</h2>
        {!open && <button type="button" className="btn small primary" onClick={() => { setOpen(true); setFrom(todayIso()); setTo(todayIso()); }}>{t(language, 'Xabar berish', 'Предупредить', 'Tell the school')}</button>}</div>
      {error && <div className="notice" role="alert">{error}</div>}
      {open ? (
        <div className="an-form">
          <div className="an-dates">
            <div>{t(language, 'Qaysi kundan', 'С какого дня', 'From')}<DateField className="input" type="date" aria-label={t(language, 'Qaysi kundan', 'С какого дня', 'From')} value={from} min={todayIso()} max={plus(todayIso(), 60)} onChange={(event) => { setFrom(event.target.value); if (event.target.value > to) setTo(event.target.value); }} /></div>
            <div>{t(language, 'Qaysi kungacha', 'По какой день', 'To')}<DateField className="input" type="date" aria-label={t(language, 'Qaysi kungacha', 'По какой день', 'To')} value={to} min={from} max={from ? plus(from, 13) : undefined} onChange={(event) => setTo(event.target.value)} /></div>
          </div>
          <div className="subject-picker">{REASONS.map((item) => <button type="button" key={item[0]} aria-pressed={reason === item[0]} className={`chip ${reason === item[0] ? 'on' : ''}`} onClick={() => setReason(item[0])}>{reason === item[0] && <Check size={12} />} {t(language, item[1], item[2], item[3])}</button>)}</div>
          <input className="input" value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder={t(language, 'Izoh (ixtiyoriy)', 'Комментарий (по желанию)', 'Comment (optional)')} />
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => { setOpen(false); setError(''); }}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
            <button type="button" className="btn primary" disabled={busy || !reason || !from || !to} onClick={() => void send()}>{t(language, 'Yuborish', 'Отправить', 'Send')}</button>
          </div>
        </div>
      ) : items.length === 0 ? <p className="muted">{t(language, 'Oldindan xabar bering — sinf rahbari qoldirishni sababli deb belgilaydi.', 'Предупредите заранее, и классный руководитель отметит пропуск уважительным.', 'Tell the school in advance and the absence will be excused.')}</p> : null}
      {items.length > 0 && <ul className="an-list">{items.slice(0, 5).map((item) => (
        <li key={item.id}><span><b>{span(item)}</b><small className="muted">{reasonText(language, item.reason)}{item.note ? ` · ${item.note}` : ''}</small></span>
          <span className="row" style={{ gap: 8 }}><Status value={item.status} language={language} />{item.status === 'sent' && <button type="button" className="btn small" disabled={busy} onClick={() => void run(() => customFetch(`${url}/${item.id}`, { method: 'DELETE' }))}>{t(language, 'Qaytarib olish', 'Отозвать', 'Take back')}</button>}</span></li>
      ))}</ul>}
    </section>
  );
}

/** The class teacher (own class) or the management (the whole school). Hidden while there is nothing to answer. */
export function AbsenceInbox({ language, classId, onAnswered }: { language: Language; classId?: string; onAnswered?: () => void }) {
  const [items, setItems] = useState<InboxNotice[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => { void customFetch<{ notices: InboxNotice[] }>('/api/me/absence-notices', { method: 'GET' }).then((data) => setItems(data.notices)).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  async function answer(id: string, accept: boolean) {
    setBusy(id); setError('');
    try { await customFetch(`/api/me/absence-notices/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accept }) }); onAnswered?.(); } catch (requestError) { setError(friendlyError(requestError, language)); }
    setBusy(''); load();
  }
  const waiting = items.filter((item) => item.status === 'sent' && (!classId || item.classId === classId));
  if (!waiting.length && !error) return null;
  return (
    <section className="panel rc-panel an-inbox">
      <div className="section-head"><h2><CalendarX2 size={16} /> {t(language, 'Ota-onalar xabar berdi', 'Родители предупредили', 'Parents told us')} <span className="cw-count">{waiting.length}</span></h2></div>
      {error && <div className="notice" role="alert">{error}</div>}
      <ul className="an-list">{waiting.map((item) => (
        <li key={item.id}><span><b>{item.pupil} · {item.className}</b><small>{span(item)} · {reasonText(language, item.reason)}{item.note ? ` · ${item.note}` : ''}</small></span>
          <span className="row" style={{ gap: 8 }}><button type="button" className="btn small" disabled={busy === item.id} onClick={() => void answer(item.id, false)}><X size={14} /> {t(language, 'Rad etish', 'Отклонить', 'Decline')}</button>
            <button type="button" className="btn small primary" disabled={busy === item.id} onClick={() => void answer(item.id, true)}><Check size={14} /> {t(language, 'Sababli deb qabul qilish', 'Принять как уважительную', 'Accept')}</button></span></li>
      ))}</ul>
    </section>
  );
}
