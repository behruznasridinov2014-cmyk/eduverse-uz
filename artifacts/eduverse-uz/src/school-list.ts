/*
 * Reads a school list typed, pasted from Excel/Word, or loaded from a file.
 * Understands, in any mix:
 *
 *   Директор: Рахимова Нигора Алишеровна          (or a «Директор» line, then the name)
 *   Завуч: Каримов Акмал Тохирович
 *   Учителя:
 *   1. Ибрагимова Шахноза — математика, физика
 *   7-А                                            (a class line: the pupils below go to 7-А)
 *   1. Каримова Азиза Рустамовна  +998 90 123 45 67  Каримов Рустам
 *
 * and the older table formats: «ФИО · Класс · Телефон родителя · ФИО родителя»,
 * or a role in the first column (ученик / учитель / родитель / завуч / директор).
 * Headers in Uzbek (Direktor, Zavuch, O‘qituvchilar, 7-A sinf) and English work too.
 */

export type ListRole = 'student' | 'teacher' | 'parent' | 'school_admin' | 'school_director';
export type ListRow = { role: ListRole; name: string; className?: string; childName?: string; phone?: string; subjects?: string[] };

const LETTER = 'A-Za-zА-Яа-яЁёЎўҚқҒғҲҳ';
const APOS = "['‘’`ʻʼ]?";

const PHONE = /^\+?[\d\s()\-]{9,18}$/;
export const isPhone = (value: string) => PHONE.test(value.trim()) && value.replace(/\D/g, '').length >= 9;

const CLASS = new RegExp(`^(?:(?:класс|sinf|class)\\s+)?(\\d{1,2})\\s*[-–—]?\\s*["«]?([${LETTER}])?["»]?(?:\\s*(?:-?\\s*)?(?:класс|кл\\.?|sinf|class))?\\s*:?$`, 'i');
/** «7а», «7 А», «7-А класс», «7-A sinf» → «7-А» / «7-A»; anything else → null. */
export function classOf(value: string): string | null {
  const match = value.trim().match(CLASS);
  if (!match) return null;
  const grade = Number(match[1]);
  if (grade < 1 || grade > 11) return null;
  return match[2] ? `${grade}-${match[2].toUpperCase()}` : String(grade);
}

/** A role word, written alone: «учитель», «Учителя», «o‘qituvchilar», «Завучи», «Director». */
export function roleOf(value: string): ListRole | null {
  const v = value.trim().toLowerCase().replace(/[.:]$/, '').replace(/\s+/g, ' ');
  const is = (pattern: string) => new RegExp(`^(?:${pattern})$`).test(v);
  if (is(`student|students|pupils?|ученик|ученица|ученики|учащиеся|o${APOS}quvchi(?:lar)?|talaba(?:lar)?`)) return 'student';
  if (is(`teachers?|учитель|учительница|учителя|преподаватель|преподаватели|педагоги?|o${APOS}qituvchi(?:lar)?|ustoz(?:lar)?`)) return 'teacher';
  if (is(`parents?|родитель|родители|мама|папа|ota-ona(?:lar)?|ota ona(?:lar)?`)) return 'parent';
  if (is(`завуч|завучи|заместитель(?: директора)?|заместители(?: директора)?|deput(?:y|ies)|zavuch(?:lar)?|o${APOS}rinbosar(?:lar)?|direktor o${APOS}rinbosari`)) return 'school_admin';
  if (is(`директор|director|direktor`)) return 'school_director';
  return null;
}

/** A section line such as «Учителя:», «Завучи», «Директор: …». Returns the role and a name written on the same line. */
function sectionOf(line: string): { role: ListRole; name: string } | null {
  const match = line.match(/^([^:–—\-\t]+?)\s*(?:[:–—]|\s-\s)\s*(.*)$/) ?? [line, line, ''];
  const head = match[1]!.trim().toLowerCase().replace(/[.:]$/, '');
  const rest = (match[2] ?? '').trim();
  const words = head.split(/\s+/);
  if (words.length > 3) return null;
  const role = roleOf(head);
  if (!role) return null;
  // «Ученики 7-А» is a class section: handled by the caller.
  return { role, name: rest };
}

const HEADER_WORDS = /^(№|n|#|фио|ф\.?\s?и\.?\s?о\.?|f\.?\s?i\.?\s?sh\.?|ism|name|full name|фамилия|класс|sinf|телефон|telefon|phone)$/i;
const cleanName = (value: string) => value.replace(/\s+/g, ' ').replace(/^[\s\-–—•·*]+|[\s\-–—•·*,;]+$/g, '').trim();
const looksLikeName = (value: string) => {
  const name = cleanName(value);
  return name.length >= 3 && name.length <= 80 && new RegExp(`[${LETTER}]{2}`).test(name) && !/\d/.test(name) && !HEADER_WORDS.test(name);
};

function splitCells(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map((cell) => cell.trim());
  if (/[;]/.test(line)) return line.split(';').map((cell) => cell.trim());
  // «Имя Фамилия, 7-А, +998…» — a comma list; but a lone «Фамилия, математика» stays readable too.
  if (line.split(',').length >= 3 || (line.includes(',') && line.split(',').some((part) => classOf(part) || isPhone(part)))) return line.split(',').map((cell) => cell.trim());
  // A phone written after the name with spaces: split it off.
  const phone = line.match(/(\+?998[\s\d()\-]{9,16}|\(?\d{2}\)?[\s\-]?\d{3}[\s\-]?\d{2}[\s\-]?\d{2})\s*$/);
  if (phone && phone.index && phone.index > 2) {
    const before = line.slice(0, phone.index).trim();
    return [...before.split(/\s{2,}/), phone[1]!.trim()];
  }
  return line.split(/\s{2,}/).map((cell) => cell.trim());
}

/** «Иванова Анна — математика, физика» → name + subjects. */
function nameAndSubjects(cell: string): { name: string; subjects: string[] } {
  const parts = cell.split(/\s[–—-]\s|\s*\(\s*|\s*\)\s*$/);
  const name = cleanName(parts[0] ?? '');
  const subjects = parts.slice(1).join(',').split(/[,/]/).map((item) => item.trim()).filter((item) => item && !classOf(item) && !isPhone(item));
  return { name, subjects };
}

export function parseSchoolList(text: string): { rows: ListRow[]; errors: number[] } {
  const rows: ListRow[] = [];
  const errors: number[] = [];
  let section: ListRole | null = null;
  let currentClass: string | undefined;

  text.split(/\r?\n/).forEach((raw, index) => {
    const lineNo = index + 1;
    let line = raw.replace(/ /g, ' ').trim();
    if (!line) return;
    // «1.», «12)», «№ 3» at the start of a line, or a number column of a table.
    line = line.replace(/^(?:№\s*)?\d{1,3}\s*[.)]\s+/, '').replace(/^\d{1,3}\t/, '').trim();
    let cells = splitCells(line).filter((cell, i, all) => cell || i < all.length - 1);
    if (cells.length > 1 && /^\d{1,3}\.?$/.test(cells[0] ?? '')) cells = cells.slice(1);
    const nonEmpty = cells.filter(Boolean);
    if (nonEmpty.length === 0) return;

    // A class line: «7-А», «7 А класс», «Ученики 7-А», «7-A sinf o‘quvchilari».
    const single = nonEmpty.length === 1 ? nonEmpty[0]! : '';
    const classLine = single && (classOf(single) ?? classOf(single.replace(new RegExp(`^(ученики|учащиеся|o${APOS}quvchilar[i]?|pupils|students)\\s+`, 'i'), '').replace(new RegExp(`\\s+(o${APOS}quvchilari|ученики)$`, 'i'), '')));
    if (classLine) { section = 'student'; currentClass = classLine; return; }

    // A section line: «Учителя:», «Директор: ФИО».
    if (nonEmpty.length <= 2 && !isPhone(nonEmpty[1] ?? '')) {
      const joined = nonEmpty.length === 2 && roleOf(nonEmpty[0]!) && !looksLikeName(nonEmpty[0]!) ? `${nonEmpty[0]}: ${nonEmpty[1]}` : single;
      const found = joined ? sectionOf(joined) : null;
      if (found) {
        if (found.role === 'student' || found.role === 'parent') { section = found.role; if (!found.name) return; }
        else if (!found.name) { section = found.role; currentClass = undefined; return; }
        if (found.name && looksLikeName(found.name)) {
          const { name, subjects } = nameAndSubjects(found.name);
          rows.push({ role: found.role, name, ...(found.role === 'teacher' && subjects.length ? { subjects } : {}) });
          if (found.role === 'school_director' || found.role === 'school_admin') section = found.role;
          return;
        }
      }
    }

    // A role in the first column (older format).
    const role = roleOf(nonEmpty[0] ?? '');
    const phone = nonEmpty.find((cell) => isPhone(cell));
    if (role && nonEmpty.length >= 2 && looksLikeName(nonEmpty[1]!)) {
      const rest = nonEmpty.slice(2).filter((cell) => cell !== phone);
      const className = rest.map(classOf).find(Boolean) ?? undefined;
      const childName = role === 'parent' ? rest.find((cell) => !classOf(cell) && looksLikeName(cell)) : undefined;
      const subjects = role === 'teacher' ? rest.filter((cell) => !classOf(cell) && !isPhone(cell)).flatMap((cell) => cell.split(/[,/]/)).map((item) => item.trim()).filter(Boolean) : [];
      rows.push({ role, name: cleanName(nonEmpty[1]!), className, childName: childName ? cleanName(childName) : undefined, phone, ...(subjects.length ? { subjects } : {}) });
      return;
    }

    // A person line under a section, or a pupil row with a class column.
    const { name, subjects } = nameAndSubjects(nonEmpty[0] ?? '');
    if (!looksLikeName(name)) {
      if (!HEADER_WORDS.test(cleanName(nonEmpty[0] ?? '')) && !nonEmpty.every((cell) => HEADER_WORDS.test(cleanName(cell)) || roleOf(cell))) errors.push(lineNo);
      return;
    }
    const rest = nonEmpty.slice(1);
    const ownClass = rest.map(classOf).find(Boolean) ?? undefined;
    const kind: ListRole | null = ownClass && (section === null || section === 'student') ? 'student' : section;
    if (!kind) { errors.push(lineNo); return; }

    if (kind === 'student') {
      const className = ownClass ?? currentClass;
      if (!className) { errors.push(lineNo); return; }
      rows.push({ role: 'student', name, className });
      const parentName = rest.find((cell) => cell !== phone && !classOf(cell) && looksLikeName(cell));
      if (phone || parentName) rows.push({ role: 'parent', name: parentName ? cleanName(parentName) : `${name} — ota-ona / родитель`, childName: name, phone });
      return;
    }
    if (kind === 'parent') {
      const childName = rest.find((cell) => cell !== phone && !classOf(cell) && looksLikeName(cell));
      rows.push({ role: 'parent', name, childName: childName ? cleanName(childName) : undefined, phone });
      return;
    }
    const extra = rest.filter((cell) => cell !== phone && !classOf(cell)).flatMap((cell) => cell.split(/[,/]/)).map((item) => item.trim()).filter(Boolean);
    const all = kind === 'teacher' ? [...subjects, ...extra].slice(0, 20) : [];
    rows.push({ role: kind, name, ...(kind === 'teacher' && ownClass ? { className: ownClass } : {}), phone, ...(all.length ? { subjects: all } : {}) });
  });

  // The same person twice in one list is created once.
  const seen = new Set<string>();
  const unique = rows.filter((row) => {
    const key = `${row.role}|${row.name.toLowerCase()}|${row.className ?? ''}|${row.childName?.toLowerCase() ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { rows: unique, errors };
}

/** A ready example list: shows the format and fills the form for a try. */
const SCHOOL_LIST_SAMPLE = `Директор: Рахимова Нигора Алишеровна
Завуч: Каримов Акмал Тохирович

Учителя:
Ибрагимова Шахноза Равшановна — математика, физика
Ахмедов Фаррух Бахромович — биология

7-А
Каримова Азиза Рустамовна  +998 90 123 45 67  Каримов Рустам
Юсупов Бекзод Алиевич

7-Б
Турсунов Жасур Бахтиёрович`;

const SCHOOL_LIST_SAMPLE_LATIN = `Direktor: Rahimova Nigora Alisherovna
Zavuch: Karimov Akmal Tohirovich

O‘qituvchilar:
Ibragimova Shahnoza Ravshanovna — matematika, fizika
Ahmedov Farruh Bahromovich — biologiya

7-A
Karimova Aziza Rustamovna  +998 90 123 45 67  Karimov Rustam
Yusupov Bekzod Aliyevich

7-B
Tursunov Jasur Baxtiyorovich`;

/** The example in the letters the reader uses: Cyrillic in Russian, Latin in Uzbek and English. */
export const schoolListSample = (language: string) => (language === 'Русский' ? SCHOOL_LIST_SAMPLE : SCHOOL_LIST_SAMPLE_LATIN);
