import type { Language } from '../school-data';

/*
 * A page to print: one slip per person (name, class, site, login, password),
 * grouped (management, teachers, each class, parents), two slips across, dashed lines to cut along.
 * It is built in a new window, so nothing is sent anywhere.
 */

export type PrintPerson = { name: string; login: string; password: string; group: string; sub?: string };

const t = (language: Language, uz: string, ru: string, en: string) => (language === 'Русский' ? ru : language === 'English' ? en : uz);
const esc = (value: string) => value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export function printLogins(people: PrintPerson[], title: string, language: Language): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  const site = window.location.host;
  const groups = new Map<string, PrintPerson[]>();
  for (const person of people) groups.set(person.group, [...(groups.get(person.group) ?? []), person]);
  const order = [...groups.keys()]; // in the order given: management, teachers, classes, parents
  const slip = (person: PrintPerson) => `
    <div class="slip">
      <b>${esc(person.name)}</b>
      ${person.sub ? `<small>${esc(person.sub)}</small>` : ''}
      <dl>
        <dt>${t(language, 'Sayt', 'Сайт', 'Site')}</dt><dd>${esc(site)}</dd>
        <dt>${t(language, 'Login', 'Логин', 'Login')}</dt><dd><code>${esc(person.login)}</code></dd>
        <dt>${t(language, 'Parol', 'Пароль', 'Password')}</dt><dd><code>${esc(person.password)}</code></dd>
      </dl>
      <p>${t(language, 'Birinchi kirishda parolni o‘zingiznikiga almashtiring.', 'При первом входе смените пароль на свой.', 'Change the password at first sign-in.')}</p>
    </div>`;
  const body = order.map((group) => `
    <section>
      <h2>${esc(group)} <span>${groups.get(group)!.length}</span></h2>
      <div class="grid">${groups.get(group)!.map(slip).join('')}</div>
    </section>`).join('');
  win.document.open();
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:16px;font:14px/1.4 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#111;background:#fff}
  header{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px}
  header h1{font-size:18px;margin:0}
  header button{font:inherit;padding:8px 16px;border-radius:999px;border:0;background:#7A5A22;color:#fff;cursor:pointer}
  section{margin-bottom:16px}
  section h2{font-size:16px;margin:0 0 8px;display:flex;gap:8px;align-items:center}
  section h2 span{font-size:12px;font-weight:600;color:#555;border:1px solid #ccc;border-radius:999px;padding:0 8px}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:0}
  .slip{border:1px dashed #999;padding:10px 12px;break-inside:avoid;page-break-inside:avoid;display:grid;gap:4px}
  .slip b{font-size:15px}
  .slip small{color:#444}
  .slip dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:4px 0 0}
  .slip dt{color:#444}
  .slip dd{margin:0}
  .slip code{font:600 15px ui-monospace,Consolas,monospace;letter-spacing:.02em}
  .slip p{margin:4px 0 0;font-size:11px;color:#444}
  @media (max-width:560px){.grid{grid-template-columns:1fr}}
  @media print{header button{display:none}body{padding:0}section{break-before:auto}}
</style></head><body>
<header><h1>${esc(title)}</h1><button onclick="window.print()">${t(language, 'Chop etish', 'Печать', 'Print')}</button></header>
${body}
<script>setTimeout(function(){window.print()},400)</script>
</body></html>`);
  win.document.close();
  return true;
}
