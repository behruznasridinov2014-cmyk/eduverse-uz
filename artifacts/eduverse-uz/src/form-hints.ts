/**
 * Replaces the browser's own grey «Заполните это поле» bubble with a hint in
 * the EDUVERSE style, in the language the person chose. Works for every form
 * at once: listens for the `invalid` event, stops the native bubble and shows
 * a small note under the field. The note goes away when the person types.
 */
type Lang = 'Uzbek' | 'Русский' | 'English';

function lang(): Lang {
  try {
    const raw = localStorage.getItem('eduverse:language');
    const value = raw ? (JSON.parse(raw) as string) : 'Uzbek';
    return value === 'Русский' || value === 'English' ? value : 'Uzbek';
  } catch {
    return 'Uzbek';
  }
}

function pick(uz: string, ru: string, en: string): string {
  const l = lang();
  return l === 'Русский' ? ru : l === 'English' ? en : uz;
}

function message(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const v = field.validity;
  if (v.valueMissing) {
    if (field instanceof HTMLSelectElement) return pick('Ro‘yxatdan tanlang', 'Выберите из списка', 'Pick one from the list');
    if (field instanceof HTMLInputElement && field.type === 'file') return pick('Faylni tanlang', 'Выберите файл', 'Choose a file');
    if (field instanceof HTMLInputElement && field.type === 'checkbox') return pick('Belgini qo‘ying', 'Поставьте галочку', 'Tick this box');
    return pick('Shu joyni to‘ldiring', 'Заполните это поле', 'Fill in this field');
  }
  if (v.typeMismatch) {
    const type = field instanceof HTMLInputElement ? field.type : '';
    if (type === 'email') return pick('Pochta manzili noto‘g‘ri', 'Неверный адрес почты', 'Wrong e-mail address');
    if (type === 'url') return pick('Havola https:// bilan boshlansin', 'Ссылка должна начинаться с https://', 'The link should start with https://');
  }
  if (v.tooShort && field instanceof HTMLInputElement) return pick(`Kamida ${field.minLength} belgi`, `Не меньше ${field.minLength} знаков`, `At least ${field.minLength} characters`);
  if (v.rangeUnderflow && field instanceof HTMLInputElement) return pick(`Kamida ${field.min}`, `Не меньше ${field.min}`, `At least ${field.min}`);
  if (v.rangeOverflow && field instanceof HTMLInputElement) return pick(`Ko‘pi bilan ${field.max}`, `Не больше ${field.max}`, `At most ${field.max}`);
  if (v.patternMismatch) return field.title || pick('Shaklini tekshiring', 'Проверьте, как написано', 'Check the format');
  return pick('Shu joyni tekshiring', 'Проверьте это поле', 'Check this field');
}

const HINT = 'ev-field-hint';

function clear(field: Element) {
  field.classList.remove('is-invalid');
  field.removeAttribute('aria-invalid');
  const next = field.nextElementSibling;
  if (next && next.classList.contains(HINT)) next.remove();
}

function show(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, first: boolean) {
  clear(field);
  field.classList.add('is-invalid');
  field.setAttribute('aria-invalid', 'true');
  const note = document.createElement('span');
  note.className = HINT;
  note.setAttribute('role', 'alert');
  note.textContent = message(field);
  field.insertAdjacentElement('afterend', note);
  const done = () => { clear(field); field.removeEventListener('input', done); field.removeEventListener('change', done); };
  field.addEventListener('input', done);
  field.addEventListener('change', done);
  if (first) {
    try { field.focus({ preventScroll: true }); } catch { /* old browser */ }
    field.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

let shownAt = 0;

export function installFormHints() {
  if (typeof document === 'undefined') return;
  document.addEventListener('invalid', (event) => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement)) return;
    event.preventDefault();
    // A form check fires `invalid` for every bad field in a row: only the first gets focus.
    const now = Date.now();
    show(field, now - shownAt > 300);
    shownAt = now;
  }, true);
}
