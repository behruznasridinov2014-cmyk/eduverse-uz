/*
 * The browser's own grey bubbles («Заполните это поле.», «Please fill out this field») look foreign in the app.
 * Every form keeps its checks, but the message is shown our way: the field gets a red frame and a short line
 * under it in the app's language, and the first such field gets the focus. Typing in the field clears it.
 */
type Lang = 'Uzbek' | 'Русский' | 'English';

function language(): Lang {
  try {
    const saved = JSON.parse(localStorage.getItem('eduverse:language') ?? '"Uzbek"');
    return saved === 'Русский' || saved === 'English' ? saved : 'Uzbek';
  } catch {
    return 'Uzbek';
  }
}

function message(field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const lang = language();
  const t = (uz: string, ru: string, en: string) => (lang === 'Русский' ? ru : lang === 'English' ? en : uz);
  const v = field.validity;
  if (v.valueMissing) return t('Bu maydonni to‘ldiring', 'Заполните это поле', 'Fill in this field');
  if (v.tooShort) return t(`Kamida ${(field as HTMLInputElement).minLength} belgi`, `Не меньше ${(field as HTMLInputElement).minLength} символов`, `At least ${(field as HTMLInputElement).minLength} characters`);
  if (v.typeMismatch) return t('Yozuv noto‘g‘ri', 'Проверьте, правильно ли написано', 'Check how it is written');
  if (v.rangeUnderflow || v.rangeOverflow) return t('Qiymat chegaradan tashqarida', 'Значение вне допустимых границ', 'The value is out of range');
  return t('Tekshirib ko‘ring', 'Проверьте поле', 'Check this field');
}

let focused = 0;

export function installFormValidity(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('invalid', (event) => {
    const field = event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    if (!field || !('validity' in field)) return;
    event.preventDefault();
    field.classList.add('is-invalid');
    field.setAttribute('aria-invalid', 'true');
    let note = field.nextElementSibling as HTMLElement | null;
    if (!note || !note.classList.contains('field-error-auto')) {
      note = document.createElement('small');
      note.className = 'field-error field-error-auto';
      note.setAttribute('role', 'alert');
      field.insertAdjacentElement('afterend', note);
    }
    note.textContent = message(field);
    // Only the first invalid field of one submit gets the focus.
    const now = Date.now();
    if (now - focused > 300) { focused = now; field.focus({ preventScroll: false }); }
  }, true);
  const clear = (event: Event) => {
    const field = event.target as HTMLElement | null;
    if (!field || !field.classList?.contains('is-invalid')) return;
    field.classList.remove('is-invalid');
    field.removeAttribute('aria-invalid');
    const note = field.nextElementSibling;
    if (note && note.classList.contains('field-error-auto')) note.remove();
  };
  document.addEventListener('input', clear, true);
  document.addEventListener('change', clear, true);
}
