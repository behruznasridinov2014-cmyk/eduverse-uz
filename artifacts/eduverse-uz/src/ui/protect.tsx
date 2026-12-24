import { useCallback, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useOptionalAuth } from '../auth-context';
import type { Language } from '../school-data';

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);

/** Leaving for less than this (a notification, a wrong key) is not counted. */
const AWAY_MS = 2000;

/**
 * Test questions: no selecting, copying, pasting, printing or right-click menu. The question is
 * covered while the pupil is in another window or tab (where an assistant or a search would be)
 * and as soon as a screenshot shortcut starts. The pupil's name is written across the question,
 * so a photo of the screen shows whose it is: a website can't stop a phone's own screenshot.
 *
 * `active` is false while no question is on screen. `onLeave` is called once for every time the
 * pupil went away or pressed a screenshot key; `leaves` is the number shown to the pupil.
 */
export function Protected({ children, className = '', language, active = true, onLeave, leaves = 0, ...rest }: HTMLAttributes<HTMLDivElement> & { children: ReactNode; language: Language; active?: boolean; onLeave?: () => void; leaves?: number }) {
  const user = useOptionalAuth()?.user;
  const [away, setAway] = useState(false);
  const awaySince = useRef<number | null>(null);
  const report = useRef(onLeave);
  report.current = onLeave;

  useEffect(() => {
    if (!active) { setAway(false); awaySince.current = null; return; }
    let timer = 0;
    const hide = () => { awaySince.current ??= Date.now(); setAway(true); };
    const show = () => {
      if (document.visibilityState !== 'visible') { hide(); return; }
      if (awaySince.current !== null && Date.now() - awaySince.current >= AWAY_MS) report.current?.();
      awaySince.current = null;
      setAway(false);
    };
    // The cover stays for a moment, otherwise the picture would be taken right after the key.
    const cover = (counts: boolean) => {
      setAway(true);
      if (counts) report.current?.();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { if (document.hasFocus()) setAway(false); }, 1500);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey;
      // Win+Shift+S and Cmd+Shift+3/4/5 begin with these keys.
      if (event.key === 'Meta' || (event.metaKey && event.shiftKey)) { cover(false); return; }
      // Letters by the place on the keyboard: the layout may be Russian or Uzbek.
      if (command && ['KeyC', 'KeyX', 'KeyP', 'KeyS', 'KeyU'].includes(event.code)) event.preventDefault();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key !== 'PrintScreen') return;
      cover(true);
      void navigator.clipboard?.writeText?.('').catch(() => {});
    };
    window.addEventListener('blur', hide);
    window.addEventListener('focus', show);
    document.addEventListener('visibilitychange', show);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('blur', hide);
      window.removeEventListener('focus', show);
      document.removeEventListener('visibilitychange', show);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [active]);

  // Opening another page of the site (the textbook, the 3D studio) in the middle of a question counts too.
  const open = useRef(active);
  open.current = active;
  useEffect(() => {
    const path = window.location.pathname;
    return () => { if (open.current && window.location.pathname !== path) report.current?.(); };
  }, []);

  const block = useCallback((event: { preventDefault: () => void }) => { event.preventDefault(); }, []);
  if (!active) return <div {...rest} className={className}>{children}</div>;
  return (
    <div
      {...rest}
      className={`protected ${away ? 'is-away' : ''} ${className}`}
      onCopy={block}
      onCut={block}
      onPaste={block}
      onDrop={block}
      onContextMenu={block}
      onDragStart={block}
    >
      {children}
      {leaves > 0 && <p className="protected-count" role="status"><ShieldAlert size={14} /> {t(language, 'Testdan chiqish yoki ekranni olish', 'Выходы из теста и снимки экрана', 'Left the test or took a screenshot')}: {leaves}</p>}
      {user && user.role === 'student' && <span className="protected-mark" aria-hidden="true">{Array.from({ length: 24 }, (_, index) => <i key={index}>{user.username}</i>)}</span>}
      {away && <div className="protected-cover" role="status"><ShieldAlert size={26} /><b>{t(language, 'Savol yashirildi', 'Вопрос скрыт', 'The question is hidden')}</b><span>{t(language, 'Testga qayting', 'Вернитесь к тесту', 'Come back to the test')}</span></div>}
    </div>
  );
}
