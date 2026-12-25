import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildTimetable, weeklyLessons, type AutoClass } from "../src/lib/auto-timetable.ts";

const NAMES = ["Математика", "Физика", "Химия", "Биология", "Русский язык", "Литература", "Узбекский язык", "Английский язык", "История", "География", "Информатика", "Физкультура"];
/** `parallel` classes of grade 7; every subject has one teacher per two classes. */
const school = (parallel: number): AutoClass[] => Array.from({ length: parallel }, (_, index) => ({
  id: `c${index}`, name: `7-${index}`, grade: 7, teachLanguage: "ru",
  subjects: NAMES.map((subject) => ({ subject, teacherId: `${subject}-${Math.floor(index / 2)}` })),
}));

function check(slots: Array<{ classId: string; weekday: number; period: number; teacherId: string }>, noWindows = true) {
  const cells = new Set<string>(); const teachers = new Set<string>(); const days = new Map<string, number[]>();
  for (const slot of slots) {
    const cell = `${slot.classId}:${slot.weekday}:${slot.period}`; const teacher = `${slot.teacherId}:${slot.weekday}:${slot.period}`;
    assert.ok(!cells.has(cell), "two lessons in one class"); assert.ok(!teachers.has(teacher), "a teacher in two classes");
    cells.add(cell); teachers.add(teacher);
    const key = `${slot.classId}:${slot.weekday}`; days.set(key, [...(days.get(key) ?? []), slot.period]);
  }
  if (noWindows) for (const [key, periods] of days) assert.deepEqual([...periods].sort((a, b) => a - b), periods.map((_, index) => index + 1), `a window in ${key}`);
}

describe("automatic timetable", () => {
  it("places every lesson of the base plan without clashes or windows", () => {
    const { slots, missing } = buildTimetable(school(6), { days: 6, periods: 7 });
    assert.deepEqual(missing, []);
    assert.equal(slots.length, 6 * NAMES.reduce((sum, name) => sum + weeklyLessons(name, 7, "ru", NAMES), 0));
    check(slots);
    assert.ok(slots.some((slot) => slot.subject === "math"));
  });
  it("keeps teachers away from lessons that already stand", () => {
    const taken = Array.from({ length: 7 }, (_, index) => ({ teacherId: "Физика-0", weekday: 1, period: index + 1 }));
    const { slots } = buildTimetable(school(1), { days: 5, periods: 7, taken });
    assert.ok(!slots.some((slot) => slot.teacherId === "Физика-0" && slot.weekday === 1));
  });
  it("names the lessons that do not fit when one teacher has too many", () => {
    const classes = school(10).map((item) => ({ ...item, subjects: [{ subject: "Математика", teacherId: "one" }] }));
    const { slots, missing } = buildTimetable(classes, { days: 5, periods: 7, maxMs: 300 });
    assert.equal(slots.length, 35);
    assert.equal(missing.reduce((sum, item) => sum + item.lessons, 0), 15);
    check(slots, false);
  });
  it("takes hours from the plan of the class language", () => {
    assert.equal(weeklyLessons("Родной язык", 5, "uz"), 4);
    assert.equal(weeklyLessons("Русский язык", 5, "uz"), 2);
    assert.equal(weeklyLessons("Узбекский язык", 5, "ru"), 3);
  });
});
