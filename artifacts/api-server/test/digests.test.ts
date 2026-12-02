import test from "node:test";
import assert from "node:assert/strict";

const { directorReportText, parentDigestText, parentDigestEmpty } = await import("../src/lib/digest-text.ts");

test("weekly report: numbers, weak classes and empty journals", () => {
  const text = directorReportText("ru", {
    schoolName: "Школа <1>", from: "2026-11-25", to: "2026-12-02",
    average: 7.8, averagePrev: 7.5, attendance: 94, attendancePrev: 96, absences: 12,
    weakClasses: [{ name: "7-Б", average: 6.1, attendance: 85 }],
    emptyJournals: [{ name: "Иванова", count: 3 }],
    unchecked: 4, uncheckedBy: [{ name: "Петров", count: 4 }], attention: 2,
  });
  assert.match(text, /Отчёт за неделю/);
  assert.match(text, /Школа &lt;1&gt;/);
  assert.match(text, /7\.8.*было 7\.5.*↑/);
  assert.match(text, /94%.*↓/);
  assert.match(text, /Иванова — 3/);
  assert.match(text, /Петров — 4/);
  assert.match(text, /\/analytics/);
  const uz = directorReportText("uz", { schoolName: "S", from: "2026-11-25", to: "2026-12-02", average: null, averagePrev: null, attendance: null, attendancePrev: null, absences: 0, weakClasses: [], emptyJournals: [], unchecked: 0, uncheckedBy: [], attention: 0 });
  assert.match(uz, /Hamma o‘qituvchilar jurnalni to‘ldirgan/);
});

test("parent evening summary: marks, absences, homework; empty day sends nothing", () => {
  const digest = {
    pupil: "Ali", date: "2026-12-02",
    marks: [{ subject: "physics", mark: 5, kind: "lesson" as const }, { subject: "math", mark: 4, kind: "homework" as const }],
    absent: ["chemistry"], late: [],
    homework: [{ subject: "biology", title: "§12, вопросы 1–3", done: false }],
    overdue: 1,
  };
  const text = parentDigestText("ru", digest);
  assert.match(text, /Итог дня/);
  assert.match(text, /Физика: <b>5<\/b>/);
  assert.match(text, /Математика: <b>4<\/b> \(домашка\)/);
  assert.match(text, /Не был\(а\) на уроке: Химия/);
  assert.match(text, /▫️ Биология/);
  assert.match(text, /Не сдано в срок: 1/);
  assert.equal(parentDigestEmpty(digest), false);
  assert.equal(parentDigestEmpty({ pupil: "A", date: "2026-12-02", marks: [], absent: [], late: [], homework: [], overdue: 0 }), true);
});
