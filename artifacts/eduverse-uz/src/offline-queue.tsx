import { useEffect, useState } from 'react';
import { ApiError, customFetch } from '@workspace/api-client-react';
import { CloudOff, RefreshCw } from 'lucide-react';
import type { Language } from './school-data';

/*
 * Weak school internet: marks and attendance saved without a connection wait on this device
 * (localStorage) and are sent by themselves when the connection is back. Both saves are
 * "put this cell / this lesson", so sending one twice is harmless.
 */

type Item = { id: string; userId: string; url: string; method: 'PUT' | 'POST'; body: string; at: number };
const KEY = 'eduverse:outbox';
const EVENT = 'eduverse:outbox-changed';

function read(): Item[] {
  try { const raw = localStorage.getItem(KEY); const list = raw ? JSON.parse(raw) as Item[] : []; return Array.isArray(list) ? list : []; } catch { return []; }
}
function write(list: Item[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(-500))); } catch { /* storage full or blocked */ }
  window.dispatchEvent(new Event(EVENT));
}

/** No answer at all (no connection), as opposed to an answer with an error. */
export function isOffline(error: unknown): boolean {
  if (error instanceof ApiError) return false;
  return (typeof navigator !== 'undefined' && navigator.onLine === false) || error instanceof TypeError;
}

/**
 * Sends a change; without a connection keeps it for later and answers "queued".
 * Errors from the server (wrong data, no rights) are thrown as usual.
 */
export async function sendOrQueue(userId: string, url: string, method: 'PUT' | 'POST', payload: unknown): Promise<'sent' | 'queued'> {
  const body = JSON.stringify(payload);
  try {
    await customFetch(url, { method, headers: { 'Content-Type': 'application/json' }, body });
    return 'sent';
  } catch (error) {
    if (!isOffline(error)) throw error;
    // A newer save of the same thing replaces the waiting one.
    const list = read().filter((item) => !(item.userId === userId && item.url === url && sameTarget(item.body, body)));
    list.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, userId, url, method, body, at: Date.now() });
    write(list);
    return 'queued';
  }
}

/** Same journal cell (pupil, date, kind, subject) or same attendance lesson (date, subject). */
function sameTarget(a: string, b: string): boolean {
  try {
    const x = JSON.parse(a) as Record<string, unknown>;
    const y = JSON.parse(b) as Record<string, unknown>;
    if ('records' in x) return x.date === y.date && x.subject === y.subject;
    return x.studentId === y.studentId && x.date === y.date && x.kind === y.kind && x.subject === y.subject;
  } catch { return false; }
}

let flushing = false;
/** Sends what waits for this user, in order. Stops at the first missing connection. */
export async function flushOutbox(userId: string): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const item of read().filter((entry) => entry.userId === userId)) {
      try {
        await customFetch(item.url, { method: item.method, headers: { 'Content-Type': 'application/json' }, body: item.body });
        sent += 1;
      } catch (error) {
        if (isOffline(error)) break;
        // The server refused it (e.g. the lesson is closed now): drop it, it can never go through.
      }
      write(read().filter((entry) => entry.id !== item.id));
    }
  } finally {
    flushing = false;
  }
  return sent;
}

export function clearOutbox() { write([]); }

/** A small line under the top bar while changes wait for the connection; sends them when it is back. */
export function OutboxBanner({ userId, language }: { userId: string; language: Language }) {
  const count = () => read().filter((item) => item.userId === userId).length;
  const [waiting, setWaiting] = useState(count);
  const [justSent, setJustSent] = useState(0);
  useEffect(() => {
    const update = () => setWaiting(count());
    const flush = () => { void flushOutbox(userId).then((sent) => { update(); if (sent) { setJustSent(sent); window.setTimeout(() => setJustSent(0), 4000); } }); };
    window.addEventListener(EVENT, update);
    window.addEventListener('online', flush);
    const timer = window.setInterval(() => { if (read().some((item) => item.userId === userId)) flush(); }, 30000);
    flush();
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('online', flush); window.clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);
  const t = (uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
  if (justSent && !waiting) return <div className="outbox-banner sent" role="status">✓ {t(`${justSent} ta belgi yuborildi`, `Отправлено отметок: ${justSent}`, `${justSent} marks sent`)}</div>;
  if (!waiting) return null;
  return (
    <div className="outbox-banner" role="status">
      <CloudOff size={16} />
      <span>{t(`Internet yo‘q: ${waiting} ta belgi shu qurilmada saqlandi. Aloqa tiklanganda o‘zi yuboriladi.`, `Нет связи: ${waiting} отметок сохранены на этом устройстве. Отправятся сами, когда появится интернет.`, `No connection: ${waiting} marks are kept on this device and will be sent when the internet is back.`)}</span>
      <button type="button" className="btn small" onClick={() => void flushOutbox(userId).then(() => setWaiting(count()))}><RefreshCw size={14} /> {t('Qayta', 'Повторить', 'Retry')}</button>
    </div>
  );
}
