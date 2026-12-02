// Kept free of imports (the tests load this file directly); same helpers as in notify.ts.
export type NoticeLang = "uz" | "ru" | "en";
const tl = (lang: NoticeLang, uz: string, ru: string, en: string) => (lang === "ru" ? ru : lang === "en" ? en : uz);
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const SUBJECTS: Array<[string[], [string, string, string]]> = [
  [["physics", "физика", "fizika"], ["Fizika", "Физика", "Physics"]],
  [["chemistry", "химия", "kimyo"], ["Kimyo", "Химия", "Chemistry"]],
  [["biology", "биология", "biologiya"], ["Biologiya", "Биология", "Biology"]],
  [["math", "mathematics", "математика", "matematika"], ["Matematika", "Математика", "Maths"]],
];
const subjectText = (lang: NoticeLang, value: string) => {
  const found = SUBJECTS.find(([names]) => names.includes(value.trim().toLowerCase()));
  return found ? tl(lang, ...found[1]) : escapeHtml(value);
};

/*
 * Texts of the two regular Telegram reports (no database here, so they are easy to test):
 *  - the director's weekly report about the school;
 *  - the parent's evening summary about a child.
 */

export const SITE = "https://eduverse-uz1.vercel.app";
const day = (iso: string) => iso.slice(5, 10).split("-").reverse().join(".");
const arrow = (now: number | null, before: number | null) => (now === null || before === null || now === before ? "" : now > before ? " ↑" : " ↓");

export type DirectorReport = {
  schoolName: string;
  from: string;
  to: string;
  average: number | null;
  averagePrev: number | null;
  attendance: number | null;
  attendancePrev: number | null;
  absences: number;
  /** Classes doing worst: low average, low attendance or falling. */
  weakClasses: Array<{ name: string; average: number | null; attendance: number | null }>;
  /** Teachers who left lessons without marks: name and number of lessons. */
  emptyJournals: Array<{ name: string; count: number }>;
  unchecked: number;
  uncheckedBy: Array<{ name: string; count: number }>;
  attention: number;
};

export function directorReportText(lang: NoticeLang, r: DirectorReport): string {
  const t = (uz: string, ru: string, en: string) => tl(lang, uz, ru, en);
  const lines = [
    `📊 <b>${t("Haftalik hisobot", "Отчёт за неделю", "Weekly report")}</b> · ${escapeHtml(r.schoolName)}`,
    `🗓 ${day(r.from)} – ${day(r.to)}`,
    "",
    `📈 ${t("O‘rtacha baho", "Средняя оценка", "Average mark")}: <b>${r.average ?? "—"}</b>${r.averagePrev !== null ? ` (${t("oldin", "было", "before")} ${r.averagePrev})` : ""}${arrow(r.average, r.averagePrev)}`,
    `✅ ${t("Davomat", "Посещаемость", "Attendance")}: <b>${r.attendance !== null ? `${r.attendance}%` : "—"}</b>${r.attendancePrev !== null ? ` (${t("oldin", "было", "before")} ${r.attendancePrev}%)` : ""}${arrow(r.attendance, r.attendancePrev)}`,
    `🚪 ${t("Qoldirilgan darslar", "Пропуски уроков", "Missed lessons")}: ${r.absences}`,
  ];
  if (r.weakClasses.length) {
    lines.push("", `⚠️ <b>${t("E’tibor kerak bo‘lgan sinflar", "Классы, где хуже всего", "Classes that need attention")}</b>`);
    for (const item of r.weakClasses.slice(0, 5)) {
      lines.push(`• ${escapeHtml(item.name)}: ${item.average ?? "—"}${item.attendance !== null ? `, ${item.attendance}%` : ""}`);
    }
  }
  if (r.emptyJournals.length) {
    lines.push("", `📕 <b>${t("Jurnal to‘ldirilmagan", "Не заполнили журнал", "Journal left empty")}</b>`);
    for (const item of r.emptyJournals.slice(0, 8)) lines.push(`• ${escapeHtml(item.name)} — ${item.count} ${t("dars", "ур.", "lessons")}`);
  } else {
    lines.push("", `📗 ${t("Hamma o‘qituvchilar jurnalni to‘ldirgan", "Все учителя заполнили журнал", "Every teacher filled in the journal")}`);
  }
  if (r.unchecked > 0) {
    lines.push("", `📝 ${t("Tekshirilmagan uy vazifalari", "Не проверено домашних работ", "Homework not checked")}: <b>${r.unchecked}</b>`);
    for (const item of r.uncheckedBy.slice(0, 5)) lines.push(`• ${escapeHtml(item.name)} — ${item.count}`);
  }
  if (r.attention > 0) lines.push("", `🧑‍🎓 ${t("Yordam kerak bo‘lgan o‘quvchilar", "Ученики, которым нужна помощь", "Pupils who need help")}: ${r.attention}`);
  lines.push("", `${t("Batafsil", "Подробно", "Details")}: ${SITE}/analytics`);
  return lines.join("\n");
}

export type ParentDigest = {
  pupil: string;
  date: string;
  marks: Array<{ subject: string; mark: number; kind: "lesson" | "homework" | "behavior" }>;
  absent: string[];
  late: string[];
  /** Homework due tomorrow (or given today): done = handed in. */
  homework: Array<{ subject: string; title: string; done: boolean }>;
  /** Homework already late (past the deadline, not handed in), last 2 weeks. */
  overdue: number;
};

export const parentDigestEmpty = (d: ParentDigest) => !d.marks.length && !d.absent.length && !d.late.length && !d.homework.length && !d.overdue;

export function parentDigestText(lang: NoticeLang, d: ParentDigest): string {
  const t = (uz: string, ru: string, en: string) => tl(lang, uz, ru, en);
  const lines = [`🌙 <b>${t("Kun yakuni", "Итог дня", "Today in school")}</b> · ${escapeHtml(d.pupil)} · ${day(d.date)}`];
  if (d.marks.length) {
    lines.push("", `⭐ <b>${t("Baholar", "Оценки", "Marks")}</b>`);
    for (const m of d.marks) {
      const what = m.kind === "homework" ? ` (${t("uy vazifasi", "домашка", "homework")})` : m.kind === "behavior" ? ` (${t("xulq", "поведение", "behaviour")})` : "";
      lines.push(`• ${subjectText(lang, m.subject)}: <b>${m.mark}</b>${what}`);
    }
  }
  if (d.absent.length) lines.push("", `🚫 ${t("Darsda bo‘lmagan", "Не был(а) на уроке", "Missed")}: ${d.absent.map((s) => subjectText(lang, s)).join(", ")}`);
  if (d.late.length) lines.push(`⏰ ${t("Kechikkan", "Опоздал(а)", "Late")}: ${d.late.map((s) => subjectText(lang, s)).join(", ")}`);
  if (!d.absent.length && !d.late.length && d.marks.length) lines.push("", `✅ ${t("Hamma darslarda bo‘lgan", "Был(а) на всех уроках", "Attended every lesson")}`);
  if (d.homework.length) {
    lines.push("", `📚 <b>${t("Uy vazifasi", "Домашнее задание", "Homework")}</b>`);
    for (const h of d.homework.slice(0, 8)) lines.push(`${h.done ? "✅" : "▫️"} ${subjectText(lang, h.subject)}: ${escapeHtml(h.title.slice(0, 80))}`);
  }
  if (d.overdue > 0) lines.push("", `❗ ${t("Muddati o‘tgan, topshirilmagan", "Не сдано в срок", "Not handed in on time")}: ${d.overdue}`);
  lines.push("", `${SITE}/parent`);
  return lines.join("\n");
}
