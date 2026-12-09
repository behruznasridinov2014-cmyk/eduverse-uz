import { useState } from 'react';
import { createPortal } from 'react-dom';
import { customFetch } from '@workspace/api-client-react';
import { Trash2 } from 'lucide-react';
import type { Language } from '../school-data';
import { friendlyError } from '../errors';

/*
 * Deleting a school for good (owner only), Apple-style alert: the owner types the
 * school's name, then «Удалить». Used in the overview list, the «Школы» table and
 * inside an opened school. The server checks the name again.
 */
const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

export function DeleteSchoolDialog({ school, people, language, onClose, onDeleted }: {
  school: { id: string; name: string };
  people?: number;
  language: Language;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const matches = typed.trim() === school.name.trim();
  async function remove() {
    setError(''); setBusy(true);
    try {
      await customFetch(`/api/admin/schools/${school.id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmName: typed }) });
      onDeleted();
    } catch (requestError) {
      setError(friendlyError(requestError, language));
      setBusy(false);
    }
  }
  const who = people === undefined
    ? t(language, 'faqat shu maktabdagi odamlarning akkauntlari', 'аккаунты людей, которые есть только в этой школе', 'the accounts of people who are only in this school')
    : t(language, `faqat shu maktabdagi ${people} kishining akkaunti`, `аккаунты ${people} человек, которые есть только в этой школе`, `the accounts of ${people} people who are only in this school`);
  return createPortal(
    <div className="ios-alert-backdrop" onClick={() => !busy && onClose()}>
      <div className="ios-alert" role="alertdialog" aria-modal="true" aria-labelledby="school-delete-title" onClick={(event) => event.stopPropagation()}>
        <div className="ios-alert-body">
          <h4 id="school-delete-title">{t(language, `«${school.name}» o‘chirilsinmi?`, `Удалить «${school.name}»?`, `Delete “${school.name}”?`)}</h4>
          <p>{t(language, `Sinflar, darslar, baholar, davomat va ${who} o‘chadi. Buni qaytarib bo‘lmaydi.`, `Удалятся классы, уроки, оценки, посещаемость и ${who}. Это нельзя отменить.`, `Classes, lessons, grades, attendance and ${who} will be deleted. This cannot be undone.`)}</p>
          <input value={typed} onChange={(event) => setTyped(event.target.value)} autoComplete="off" autoFocus aria-label={t(language, 'Maktab nomi', 'Название школы', 'School name')} placeholder={t(language, 'Maktab nomini yozing', 'Впишите название школы', 'Type the school name')} />
          {error && <p className="ios-alert-error" role="alert">{error}</p>}
        </div>
        <div className="ios-alert-actions">
          <button type="button" disabled={busy} onClick={onClose}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
          <button type="button" className="destructive" disabled={busy || !matches} onClick={() => void remove()}>{t(language, 'O‘chirish', 'Удалить', 'Delete')}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A small red trash button that opens the dialog. */
export function DeleteSchoolButton({ school, people, language, onDeleted }: { school: { id: string; name: string }; people?: number; language: Language; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn small school-delete-btn" title={t(language, 'Maktabni o‘chirish', 'Удалить школу', 'Delete school')} aria-label={t(language, `«${school.name}»ni o‘chirish`, `Удалить «${school.name}»`, `Delete “${school.name}”`)} onClick={() => setOpen(true)}><Trash2 size={14} /></button>
      {open && <DeleteSchoolDialog school={school} people={people} language={language} onClose={() => setOpen(false)} onDeleted={() => { setOpen(false); onDeleted(); }} />}
    </>
  );
}
