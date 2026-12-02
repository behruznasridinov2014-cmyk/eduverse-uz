import { useEffect, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { Phone, RefreshCw } from 'lucide-react';
import type { Language } from './school-data';
import { Select } from './ui/select';
import { LoadingBlock } from './ui/loading';
import { friendlyError } from './errors';

/* The owner's list of requests sent from the public page /for-schools. */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
type Lead = { id: string; name: string; role: string | null; phone: string; schoolName: string; city: string | null; pupils: number | null; message: string | null; status: string; createdAt: string };
const STATUS: Array<[string, [string, string, string]]> = [
  ['new', ['Yangi', 'Новая', 'New']],
  ['called', ['Qo‘ng‘iroq qilindi', 'Позвонили', 'Called']],
  ['pilot', ['Pilotda', 'На пилоте', 'On pilot']],
  ['won', ['Ulandi', 'Подключили', 'Signed']],
  ['lost', ['Rad etdi', 'Отказ', 'Lost']],
];

export function SchoolLeadsPanel({ language }: { language: Language }) {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [error, setError] = useState('');
  const load = () => { setError(''); void customFetch<{ leads: Lead[] }>('/api/admin/school-leads', { method: 'GET' }).then((r) => setLeads(r.leads)).catch((e) => setError(friendlyError(e, language))); };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function setStatus(id: string, status: string) {
    setLeads((list) => list?.map((item) => (item.id === id ? { ...item, status } : item)) ?? null);
    await customFetch(`/api/admin/school-leads/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) }).catch((e) => setError(friendlyError(e, language)));
  }
  return (
    <section className="panel">
      <div className="section-head">
        <h2>{t(language, 'Maktablardan arizalar', 'Заявки от школ', 'Requests from schools')}</h2>
        <button type="button" className="btn small" onClick={load} aria-label={t(language, 'Yangilash', 'Обновить', 'Refresh')}><RefreshCw size={14} /></button>
      </div>
      <p className="muted">{t(language, 'Sahifa', 'Страница для школ', 'Public page')}: <a href="/for-schools" target="_blank" rel="noreferrer">{window.location.host}/for-schools</a></p>
      {error && <div className="notice" role="alert">{error}</div>}
      {!leads ? <LoadingBlock language={language} kind="inline" /> : leads.length === 0 ? <p className="muted">{t(language, 'Hozircha ariza yo‘q.', 'Заявок пока нет.', 'No requests yet.')}</p> : (
        <ul className="eco-list">
          {leads.map((lead) => (
            <li key={lead.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(140px,180px)', gap: 12, alignItems: 'center' }}>
              <span>
                <b>{lead.schoolName}</b>{lead.city ? ` · ${lead.city}` : ''}{lead.pupils ? ` · ${lead.pupils} ${t(language, 'o‘quvchi', 'уч.', 'pupils')}` : ''}<br />
                <span className="muted">{lead.name}{lead.role ? ` (${lead.role})` : ''} · <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`}><Phone size={12} /> {lead.phone}</a> · {new Date(lead.createdAt).toLocaleDateString()}</span>
                {lead.message && <><br /><span className="muted">{lead.message}</span></>}
              </span>
              <Select className="input" value={lead.status} onChange={(event) => void setStatus(lead.id, event.target.value)} aria-label={t(language, 'Holat', 'Статус', 'Status')}>
                {STATUS.map(([key, label]) => <option key={key} value={key}>{t(language, ...label)}</option>)}
              </Select>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
