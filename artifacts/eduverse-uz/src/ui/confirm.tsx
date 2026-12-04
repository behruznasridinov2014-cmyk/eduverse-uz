import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './modal';

/**
 * «Are you sure?» in the EDUVERSE window instead of the grey browser box.
 *   if (!(await askConfirm('Удалить «Физика 7»?'))) return;
 * Yes / No are in the language the person chose; Escape, ✕ or a tap outside mean «No».
 */
const WORDS = {
  Uzbek: { title: 'Tasdiqlang', yes: 'Ha', no: 'Bekor qilish' },
  Русский: { title: 'Подтвердите', yes: 'Да', no: 'Отмена' },
  English: { title: 'Please confirm', yes: 'Yes', no: 'Cancel' },
} as const;

function words() {
  try {
    const saved = JSON.parse(localStorage.getItem('eduverse:language') ?? '"Uzbek"') as keyof typeof WORDS;
    return WORDS[saved] ?? WORDS.Uzbek;
  } catch { return WORDS.Uzbek; }
}

function ConfirmWindow({ message, onDone }: { message: string; onDone: (answer: boolean) => void }) {
  const text = words();
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { yesRef.current?.focus(); }, []);
  return (
    <Modal
      title={text.title}
      onClose={() => onDone(false)}
      footer={<div className="ev-confirm-actions">
        <button type="button" className="btn" onClick={() => onDone(false)}>{text.no}</button>
        <button ref={yesRef} type="button" className="btn primary" onClick={() => onDone(true)}>{text.yes}</button>
      </div>}
    >
      <p className="ev-confirm-text"><AlertTriangle size={18} aria-hidden="true" /> <span>{message}</span></p>
    </Modal>
  );
}

export function askConfirm(message: string): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    let settled = false;
    const done = (answer: boolean) => {
      if (settled) return;
      settled = true;
      resolve(answer);
      // Let the closing animation play before the window is removed.
      window.setTimeout(() => { root.unmount(); host.remove(); }, 320);
      root.render(<></>);
    };
    root.render(<ConfirmWindow message={message} onDone={done} />);
  });
}
