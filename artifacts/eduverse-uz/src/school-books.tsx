import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { BookOpen, Check, ExternalLink, FileUp, Link2, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import type { Language } from './school-data';
import { Select } from './ui/select';
import { TEACHER_SUBJECTS } from './ui/config';
import { friendlyError } from './errors';
import { LoadingBlock } from './ui/loading';
import { PlanButton, PlanView, usePlans } from './book-plan';
import { startBookPlan } from './plan-runner';
import { makeCover } from './pdf-cover';

const PdfViewer = lazy(() => import('./pdf-viewer').then((m) => ({ default: m.PdfViewer })));

/*
 * The school's own textbooks. The director or deputy adds a book: a PDF file (sent in small parts)
 * or a link. Teachers, pupils and parents of the school read it in «Textbooks».
 */

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

type SchoolBook = { id: string; title: string; subject: string; grade: number | null; language: string; kind: 'link' | 'file'; url: string | null; size: number; parts: number; status: string; cover?: string | null };
const PART = 2.5 * 1024 * 1024;
const MAX = 40 * 1024 * 1024;
const LANGS: Array<[string, [string, string, string]]> = [['uz', ['O‘zbekcha', 'Узбекский', 'Uzbek']], ['ru', ['Ruscha', 'Русский', 'Russian']], ['en', ['Inglizcha', 'Английский', 'English']]];

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
function fromBase64(data: string): Uint8Array {
  const text = atob(data);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i);
  return out;
}

export function useSchoolBooks(schoolId: string | undefined) {
  const [books, setBooks] = useState<SchoolBook[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const load = useCallback(async () => {
    if (!schoolId) { setBooks([]); return; }
    try {
      const data = await customFetch<{ books: SchoolBook[]; canManage: boolean }>(`/api/schools/${schoolId}/books`, { method: 'GET' });
      setBooks(data.books); setCanManage(data.canManage);
    } catch { setBooks([]); }
  }, [schoolId]);
  useEffect(() => { void load(); }, [load]);
  return { books, canManage, reload: load };
}

/** Opens a school book: a file is put together from its parts and shown in the reader; a link opens in a new tab. */
function BookReader({ schoolId, book, language, onClose, onCover }: { schoolId: string; book: SchoolBook; language: Language; onClose: () => void; onCover?: () => void }) {
  const [data, setData] = useState<Uint8Array | null>(null);
  const [got, setGot] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const chunks: Uint8Array[] = [];
        for (let i = 0; i < book.parts; i += 1) {
          const part = await customFetch<{ data: string }>(`/api/schools/${schoolId}/books/${book.id}/parts/${i}`, { method: 'GET' });
          chunks.push(fromBase64(part.data));
          if (!alive) return;
          setGot(i + 1);
        }
        const all = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
        let at = 0;
        for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
        if (alive) setData(all);
        // A book added before covers existed gets its cover the first time the director opens it.
        if (onCover && !book.cover) {
          const cover = await makeCover(all);
          if (cover) { await customFetch(`/api/schools/${schoolId}/books/${book.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cover }) }).catch(() => {}); onCover(); }
        }
      } catch (requestError) {
        if (alive) setError(friendlyError(requestError, language));
      }
    })();
    return () => { alive = false; };
  }, [schoolId, book.id, book.parts, language]);
  return (
    <section className="school-book-reader">
      <div className="row-between school-book-reader-head">
        <b><BookOpen size={16} /> {book.title}</b>
        <button type="button" className="btn small" onClick={onClose}><X size={14} /> {t(language, 'Yopish', 'Закрыть', 'Close')}</button>
      </div>
      {error ? <div className="notice" role="alert">{error}</div>
        : data ? <Suspense fallback={<LoadingBlock language={language} />}><PdfViewer url={`/school-books/${book.id}.pdf`} title={book.title} language={language} data={data} /></Suspense>
        : <div className="school-book-loading"><LoadingBlock language={language} kind="inline" /><span className="muted">{t(language, `Kitob yuklanmoqda… ${got}/${book.parts}`, `Книга загружается… ${got} из ${book.parts}`, `Loading the book… ${got}/${book.parts}`)}</span></div>}
    </section>
  );
}

/** Add a book. From a class the subject, grade and language come filled in. */
export function AddBook({ schoolId, language, onAdded, initial, heading }: {
  schoolId: string; language: Language; onAdded: () => void;
  initial?: { title?: string; subject?: string; grade?: number; lang?: string }; heading?: string;
}) {
  const [mode, setMode] = useState<'file' | 'link'>('file');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [subject, setSubject] = useState(initial?.subject ?? '');
  const [grade, setGrade] = useState(initial?.grade ? String(initial.grade) : '');
  const [lang, setLang] = useState(initial?.lang ?? (language === 'Русский' ? 'ru' : language === 'English' ? 'en' : 'uz'));
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function save() {
    setError('');
    if (title.trim().length < 2) { setError(t(language, 'Kitob nomini yozing.', 'Напишите название книги.', 'Write the name of the book.')); return; }
    if (mode === 'file' && !file) { setError(t(language, 'PDF faylni tanlang.', 'Выберите PDF-файл.', 'Choose a PDF file.')); return; }
    if (mode === 'file' && file && file.size > MAX) { setError(t(language, 'Fayl 40 MB dan katta. Havola orqali qo‘shing.', 'Файл больше 40 МБ. Добавьте его ссылкой.', 'The file is over 40 MB. Add it as a link.')); return; }
    setBusy(true);
    try {
      const base = { title: title.trim(), subject, grade: grade ? Number(grade) : null, language: lang };
      if (mode === 'link') {
        await customFetch(`/api/schools/${schoolId}/books`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base, kind: 'link', url: url.trim() }) });
      } else {
        const bytes = new Uint8Array(await file!.arrayBuffer());
        setProgress(t(language, 'Muqova tayyorlanmoqda…', 'Готовим обложку…', 'Making the cover…'));
        const cover = await makeCover(bytes);
        const created = await customFetch<{ id: string; parts: number }>(`/api/schools/${schoolId}/books`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...base, kind: 'file', size: bytes.length, cover }) });
        for (let i = 0; i < created.parts; i += 1) {
          setProgress(t(language, `Yuborilmoqda ${i + 1}/${created.parts}`, `Отправляется ${i + 1} из ${created.parts}`, `Sending ${i + 1}/${created.parts}`));
          await customFetch(`/api/schools/${schoolId}/books/${created.id}/parts/${i}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: toBase64(bytes.subarray(i * PART, (i + 1) * PART)) }) });
        }
        // The lessons are prepared by themselves: topics by quarters, slides, tests, homework, 3D.
        setProgress(t(language, 'Darslar tayyorlana boshlandi…', 'Начинаем готовить уроки…', 'Starting to prepare the lessons…'));
        await startBookPlan(schoolId, created.id).catch(() => { /* reading books is off: the book is still added */ });
      }
      setTitle(''); setUrl(''); setFile(null); if (input.current) input.current.value = '';
      onAdded();
    } catch (requestError) {
      setError(friendlyError(requestError, language));
      onAdded();
    } finally {
      setBusy(false); setProgress('');
    }
  }
  return (
    <section className="panel school-book-add">
      <h3><Plus size={16} /> {heading ?? t(language, 'Darslik qo‘shish', 'Добавить учебник', 'Add a textbook')}</h3>
      <p className="muted school-book-auto">{t(language,
        'PDF yuklangandan keyin sayt o‘zi darslarni tayyorlaydi: choraklar bo‘yicha mavzular, slaydlar, savollar, test, uy vazifasi va 3D.',
        'После загрузки PDF сайт сам готовит уроки: темы по четвертям, слайды, вопросы, тест, домашку и 3D.',
        'After the PDF is added the site prepares the lessons itself: topics by term, slides, questions, a test, homework and 3D.')}</p>
      <div className="school-book-mode" role="group">
        <button type="button" className={`btn small ${mode === 'file' ? 'primary' : ''}`} onClick={() => setMode('file')}><FileUp size={14} /> {t(language, 'PDF fayl', 'PDF-файл', 'PDF file')}</button>
        <button type="button" className={`btn small ${mode === 'link' ? 'primary' : ''}`} onClick={() => setMode('link')}><Link2 size={14} /> {t(language, 'Havola', 'Ссылка', 'Link')}</button>
      </div>
      <div className="school-book-form">
        <label><span>{t(language, 'Nomi', 'Название', 'Title')}</span><input className="input" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder={t(language, 'Ona tili 5-sinf', 'Родной язык 5 класс', 'Native language grade 5')} /></label>
        <label><span>{t(language, 'Fan', 'Предмет', 'Subject')}</span>
          <Select className="input" value={subject} onChange={(event) => setSubject(event.target.value)}>
            <option value="">{t(language, '— tanlang —', '— выберите —', '— choose —')}</option>
            {TEACHER_SUBJECTS.map((item) => <option key={item[1]} value={item[1]}>{t(language, item[0], item[1], item[2])}</option>)}
          </Select>
        </label>
        <label><span>{t(language, 'Sinf', 'Класс', 'Grade')}</span>
          <Select className="input" value={grade} onChange={(event) => setGrade(event.target.value)}>
            <option value="">{t(language, 'Hammaga', 'Для всех', 'For everyone')}</option>
            {Array.from({ length: 11 }, (_, i) => i + 1).map((g) => <option key={g} value={g}>{t(language, `${g}-sinf`, `${g} класс`, `Grade ${g}`)}</option>)}
          </Select>
        </label>
        <label><span>{t(language, 'Tili', 'Язык', 'Language')}</span>
          <Select className="input" value={lang} onChange={(event) => setLang(event.target.value)}>
            {LANGS.map(([value, name]) => <option key={value} value={value}>{t(language, ...name)}</option>)}
          </Select>
        </label>
        {mode === 'file'
          ? <label className="wide"><span>{t(language, 'PDF fayl (40 MB gacha)', 'PDF-файл (до 40 МБ)', 'PDF file (up to 40 MB)')}</span><span className="file-pick"><span className="btn small"><Upload size={14} /> {t(language, 'Faylni tanlash', 'Выбрать файл', 'Choose a file')}</span><span className={file ? 'file-pick-name' : 'file-pick-name muted'}>{file ? `${file.name} · ${Math.max(0.1, file.size / 1048576).toFixed(1)} MB` : t(language, 'Fayl tanlanmagan', 'Файл не выбран', 'No file chosen')}</span><input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></span></label>
          : <label className="wide"><span>{t(language, 'Havola (Google Disk va boshqalar)', 'Ссылка (Google Диск и др.)', 'Link (Google Drive etc.)')}</span><input className="input" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://" /></label>}
      </div>
      {error && <div className="notice" role="alert">{error}</div>}
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}><Plus size={15} /> {t(language, 'Qo‘shish', 'Добавить', 'Add')}</button>
        {progress && <span className="muted">{progress}</span>}
      </div>
    </section>
  );
}

/** The director corrects a book's name, subject, grade or language. */
function BookEdit({ schoolId, book, language, onDone }: { schoolId: string; book: SchoolBook; language: Language; onDone: () => void }) {
  const [title, setTitle] = useState(book.title);
  const [subject, setSubject] = useState(book.subject);
  const [grade, setGrade] = useState(book.grade ? String(book.grade) : '');
  const [lang, setLang] = useState(book.language);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setError('');
    try {
      await customFetch(`/api/schools/${schoolId}/books/${book.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, subject, grade: grade ? Number(grade) : null, language: lang }) });
      onDone();
    } catch (saveError) { setError(friendlyError(saveError, language)); } finally { setBusy(false); }
  }
  return (
    <div className="school-book-edit">
      <input className="input" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} aria-label={t(language, 'Nomi', 'Название', 'Title')} />
      <Select className="input" value={subject} onChange={(event) => setSubject(event.target.value)} aria-label={t(language, 'Fan', 'Предмет', 'Subject')}>
        <option value="">{t(language, '— tanlang —', '— выберите —', '— choose —')}</option>
        {TEACHER_SUBJECTS.map((item) => <option key={item[1]} value={item[1]}>{t(language, item[0], item[1], item[2])}</option>)}
      </Select>
      <Select className="input" value={grade} onChange={(event) => setGrade(event.target.value)} aria-label={t(language, 'Sinf', 'Класс', 'Grade')}>
        <option value="">{t(language, 'Hammaga', 'Для всех', 'For everyone')}</option>
        {Array.from({ length: 11 }, (_, i) => i + 1).map((g) => <option key={g} value={g}>{t(language, `${g}-sinf`, `${g} класс`, `Grade ${g}`)}</option>)}
      </Select>
      <Select className="input" value={lang} onChange={(event) => setLang(event.target.value)} aria-label={t(language, 'Tili', 'Язык', 'Language')}>
        {LANGS.map(([value, name]) => <option key={value} value={value}>{t(language, ...name)}</option>)}
      </Select>
      {error && <small className="notice" role="alert">{error}</small>}
      <div className="row" style={{ gap: 6 }}>
        <button type="button" className="btn small primary" disabled={busy} onClick={() => void save()}><Check size={14} /> {t(language, 'Saqlash', 'Сохранить', 'Save')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={onDone}>{t(language, 'Bekor qilish', 'Отмена', 'Cancel')}</button>
      </div>
    </div>
  );
}

const subjectName = (language: Language, value: string) => {
  const item = TEACHER_SUBJECTS.find((entry) => entry[1] === value);
  return item ? t(language, item[0], item[1], item[2]) : value;
};

/** The list of the school's books. `manage`: the director's tab with the add form and delete buttons. */
export function SchoolBooks({ schoolId, language, manage = false }: { schoolId: string | undefined; language: Language; manage?: boolean }) {
  const { books, canManage, reload } = useSchoolBooks(schoolId);
  const [open, setOpen] = useState<SchoolBook | null>(null);
  const { plans, canBuild, reload: reloadPlans } = usePlans(schoolId);
  const [planOf, setPlanOf] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // «Open in textbook» from a lesson: open that book on the topic's page.
  useEffect(() => {
    if (!books) return;
    let wanted: { bookId?: string; page?: number } | null = null;
    try { wanted = JSON.parse(localStorage.getItem('eduverse:open-school-book') ?? 'null'); localStorage.removeItem('eduverse:open-school-book'); } catch { /* private mode */ }
    const book = wanted?.bookId ? books.find((item) => item.id === wanted!.bookId && item.status === 'ready' && item.kind === 'file') : undefined;
    if (!book) return;
    try { if (wanted?.page) localStorage.setItem(`eduverse:pdf-page:/school-books/${book.id}.pdf`, String(wanted.page)); } catch { /* private mode */ }
    setOpen(book);
  }, [books]);
  if (!schoolId || books === null) return manage ? <LoadingBlock language={language} /> : null;
  const editable = manage && canManage;
  if (!editable && books.length === 0) return null;
  async function remove(book: SchoolBook) {
    if (!window.confirm(t(language, `«${book.title}» o‘chirilsinmi?`, `Удалить «${book.title}»?`, `Delete “${book.title}”?`))) return;
    await customFetch(`/api/schools/${schoolId}/books/${book.id}`, { method: 'DELETE' }).catch(() => {});
    void reload();
  }
  return (
    <section className="school-books">
      {editable && <AddBook schoolId={schoolId} language={language} onAdded={() => void reload()} />}
      <h2 className="home-section-title">{t(language, 'Maktab darsliklari', 'Учебники школы', 'School textbooks')} <span className="tag">{books.filter((book) => book.status === 'ready').length}</span></h2>
      {planOf && plans.find((plan) => plan.bookId === planOf) && <PlanView schoolId={schoolId} plan={plans.find((plan) => plan.bookId === planOf)!} manage={editable} language={language} onClose={() => setPlanOf(null)} onChanged={() => void reloadPlans()} />}
      {open && <BookReader schoolId={schoolId} book={open} language={language} onClose={() => setOpen(null)} onCover={editable ? () => void reload() : undefined} />}
      {books.length === 0
        ? <p className="muted">{t(language, 'Hali kitob yo‘q. Yuqorida qo‘shing — o‘qituvchilar, o‘quvchilar va ota-onalar «Darsliklar» bo‘limida ko‘radi.', 'Книг пока нет. Добавьте выше — учителя, ученики и родители увидят их в «Учебниках».', 'No books yet. Add one above: teachers, pupils and parents see them in «Textbooks».')}</p>
        : <div className="school-book-list">
          {books.map((book) => (
            <article key={book.id} className="school-book-card">
              {book.cover ? <img className="school-book-cover" src={book.cover} alt="" loading="lazy" /> : <span className="school-book-icon"><BookOpen size={20} /></span>}
              <div className="school-book-text">
                {editing === book.id ? <BookEdit schoolId={schoolId} book={book} language={language} onDone={() => { setEditing(null); void reload(); void reloadPlans(); }} /> : <b>{book.title}</b>}
                <small className="muted">{[book.subject && subjectName(language, book.subject), book.grade ? t(language, `${book.grade}-sinf`, `${book.grade} класс`, `Grade ${book.grade}`) : t(language, 'hammaga', 'для всех', 'everyone'), LANGS.find(([value]) => value === book.language)?.[1][language === 'Русский' ? 1 : language === 'English' ? 2 : 0], book.kind === 'file' ? `${Math.max(0.1, book.size / 1048576).toFixed(1)} MB` : t(language, 'havola', 'ссылка', 'link')].filter(Boolean).join(' · ')}</small>
                {book.status !== 'ready' && <small className="tag gold">{t(language, 'Yuborilmagan — o‘chirib, qayta qo‘shing', 'Не догрузилась — удалите и добавьте снова', 'Not fully sent: delete and add again')}</small>}
              </div>
              <div className="school-book-actions">
                {book.status === 'ready' && (book.kind === 'link'
                  ? <a className="btn small primary" href={book.url ?? '#'} target="_blank" rel="noreferrer"><ExternalLink size={14} /> {t(language, 'Ochish', 'Открыть', 'Open')}</a>
                  : <button type="button" className="btn small primary" onClick={() => setOpen(book)}><BookOpen size={14} /> {t(language, 'Ochish', 'Открыть', 'Open')}</button>)}
                {editable && editing !== book.id && <button type="button" className="btn small" onClick={() => setEditing(book.id)} aria-label={t(language, 'O‘zgartirish', 'Изменить', 'Edit')}><Pencil size={14} /></button>}
                {editable && <button type="button" className="btn small" onClick={() => void remove(book)} aria-label={t(language, 'O‘chirish', 'Удалить', 'Delete')}><Trash2 size={14} /></button>}
              </div>
              {book.kind === 'file' && book.status === 'ready' && <div className="school-book-plan"><PlanButton schoolId={schoolId} bookId={book.id} plan={plans.find((plan) => plan.bookId === book.id)} canBuild={canBuild} manage={editable} language={language} onOpen={() => { setPlanOf(book.id); setTimeout(() => document.querySelector('.book-plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }} onChanged={() => void reloadPlans()} /></div>}
            </article>
          ))}
        </div>}
    </section>
  );
}
