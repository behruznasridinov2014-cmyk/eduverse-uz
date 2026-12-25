/**
 * The weekly timetable made by itself from what the director already chose in the class wizard:
 * which teacher gives which subject in each class. Lessons a week follow the national base plan for
 * 2026–2027 (Uzbek- and Russian-language schools). A teacher is never in two classes at once, a subject
 * comes once a day while its hours allow it, and a class gets a window only when there is no other way.
 */

export type AutoSlot = { classId: string; weekday: number; period: number; subject: string; teacherId: string };
export type AutoClass = { id: string; name: string; grade: number; teachLanguage: string | null; subjects: Array<{ subject: string; teacherId: string }> };
export type AutoResult = {
  slots: AutoSlot[];
  /** Lessons that found no place: usually the teacher has more lessons than free hours. */
  missing: Array<{ classId: string; className: string; subject: string; teacherId: string; lessons: number }>;
};

/** Subjects with a ready course are stored in the timetable by their code, the others by name. */
const CODE: Record<string, string> = { "Математика": "math", "Физика": "physics", "Химия": "chemistry", "Биология": "biology" };

/** Lessons a week, grades 1…11 (base plan 2026–2027; half hours of geography are rounded up). */
const NATIVE_UZ = [4, 4, 4, 4, 4, 4, 3, 3, 3, 2, 2];
const NATIVE_RU = [4, 4, 4, 4, 3, 3, 2, 2, 2, 1, 1];
const RUSSIAN_IN_UZ = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2];
const UZBEK_IN_RU = [1, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3];
const HOURS: Record<string, number[]> = {
  "Литература": [4, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2],
  "Английский язык": [1, 2, 2, 2, 4, 4, 4, 3, 3, 2, 2],
  "История": [1, 1, 1, 1, 2, 2, 3, 3, 3, 2, 2],
  "Математика": [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5],
  "Алгебра": [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
  "Геометрия": [2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
  "Информатика": [1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2],
  // Before grade 7 these are one «science» subject; a school that splits it gets an hour of each.
  "Физика": [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  "Химия": [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  "Биология": [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  "География": [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 1],
  "Физкультура": [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2],
};

export function weeklyLessons(subject: string, grade: number, teachLanguage: string | null, classSubjects: string[] = []): number {
  const at = Math.min(11, Math.max(1, Math.round(grade))) - 1;
  const russian = teachLanguage === "ru";
  const separateNative = classSubjects.includes("Родной язык");
  if (subject === "Родной язык") return (russian ? NATIVE_RU : NATIVE_UZ)[at]!;
  if (subject === "Русский язык") return (russian && !separateNative ? NATIVE_RU : RUSSIAN_IN_UZ)[at]!;
  if (subject === "Узбекский язык") return (russian ? UZBEK_IN_RU : separateNative ? RUSSIAN_IN_UZ : NATIVE_UZ)[at]!;
  // Mathematics next to algebra and geometry would be counted twice.
  if (subject === "Математика" && (classSubjects.includes("Алгебра") || classSubjects.includes("Геометрия"))) return 1;
  return HOURS[subject]?.[at] ?? 2;
}

/** A small repeatable random source: the same school always gets the same timetable. */
function randomFrom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

type Need = { subject: string; teacherId: string; left: number; perDay: number };

function attempt(classes: AutoClass[], days: number, periods: number, taken: Set<string>, seed: number) {
  const random = randomFrom(seed);
  const busy = new Set(taken);
  const slots: AutoSlot[] = [];
  const load = new Map<string, number>();
  const plans = classes.map((item) => {
    const names = item.subjects.map((entry) => entry.subject);
    const needs: Need[] = item.subjects.map((entry) => {
      const left = weeklyLessons(entry.subject, item.grade, item.teachLanguage, names);
      load.set(entry.teacherId, (load.get(entry.teacherId) ?? 0) + left);
      return { subject: entry.subject, teacherId: entry.teacherId, left, perDay: Math.ceil(left / days) };
    });
    const total = needs.reduce((sum, need) => sum + need.left, 0);
    // The week is even: the first days take the extra lesson.
    const quota = Array.from({ length: days }, (_, day) => Math.min(periods, Math.floor(total / days) + (day < total % days ? 1 : 0)));
    return { item, needs, quota, today: Array.from({ length: days }, () => new Map<string, number>()), stopped: new Set<number>() };
  });
  for (let period = 1; period <= periods; period += 1) {
    for (let day = 0; day < days; day += 1) {
      const waiting = plans.filter((plan) => period <= plan.quota[day]! && !plan.stopped.has(day));
      const choices = (plan: (typeof plans)[number]) => plan.needs.filter((need) =>
        need.left > 0 && (plan.today[day]!.get(need.subject) ?? 0) < need.perDay && !busy.has(`${need.teacherId}:${day + 1}:${period}`));
      while (waiting.length) {
        // The class with the fewest possible lessons chooses first.
        let best = 0; let bestCount = Infinity;
        waiting.forEach((plan, index) => {
          const count = choices(plan).length + random() * 0.5;
          if (count < bestCount) { best = index; bestCount = count; }
        });
        const plan = waiting.splice(best, 1)[0]!;
        const options = choices(plan);
        // Nothing fits now: the day of this class ends here, so it gets no window.
        if (!options.length) { plan.stopped.add(day); continue; }
        const need = options.map((option) => ({ option, score: option.left * 2 + (load.get(option.teacherId) ?? 0) / 8 + random() * 2 }))
          .sort((a, b) => b.score - a.score)[0]!.option;
        need.left -= 1;
        load.set(need.teacherId, (load.get(need.teacherId) ?? 1) - 1);
        plan.today[day]!.set(need.subject, (plan.today[day]!.get(need.subject) ?? 0) + 1);
        busy.add(`${need.teacherId}:${day + 1}:${period}`);
        slots.push({ classId: plan.item.id, weekday: day + 1, period, subject: need.subject, teacherId: need.teacherId });
      }
    }
  }
  // What is left goes to the end of a day; only when that is impossible, to any free hour.
  let windows = 0;
  for (const endOnly of [true, false]) {
    for (const plan of plans) {
      const held = new Set(slots.filter((slot) => slot.classId === plan.item.id).map((slot) => `${slot.weekday}:${slot.period}`));
      const length = (day: number) => [...held].filter((key) => key.startsWith(`${day + 1}:`)).length;
      for (const need of plan.needs) {
        while (need.left > 0) {
          const free: Array<{ day: number; period: number; same: number }> = [];
          for (let day = 0; day < days; day += 1) {
            for (let period = 1; period <= periods; period += 1) {
              if (held.has(`${day + 1}:${period}`) || busy.has(`${need.teacherId}:${day + 1}:${period}`)) continue;
              if (endOnly && period !== length(day) + 1) continue;
              free.push({ day, period, same: plan.today[day]!.get(need.subject) ?? 0 });
            }
          }
          const place = free.sort((x, y) => x.same - y.same || x.period - y.period)[0];
          if (!place) break;
          if (place.period !== length(place.day) + 1) windows += 1;
          need.left -= 1;
          held.add(`${place.day + 1}:${place.period}`);
          plan.today[place.day]!.set(need.subject, place.same + 1);
          busy.add(`${need.teacherId}:${place.day + 1}:${place.period}`);
          slots.push({ classId: plan.item.id, weekday: place.day + 1, period: place.period, subject: need.subject, teacherId: need.teacherId });
        }
      }
    }
  }
  const missing = plans.flatMap((plan) => plan.needs.filter((need) => need.left > 0)
    .map((need) => ({ classId: plan.item.id, className: plan.item.name, subject: need.subject, teacherId: need.teacherId, lessons: need.left })));
  let repeats = 0;
  for (const plan of plans) for (const day of plan.today) for (const need of plan.needs) repeats += Math.max(0, (day.get(need.subject) ?? 0) - need.perDay);
  return { slots, missing, cost: missing.reduce((sum, item) => sum + item.lessons, 0) * 100 + windows * 3 + repeats };
}

/** `taken`: lessons that already stand in other classes; their teachers are busy at that time. */
export function buildTimetable(classes: AutoClass[], options: { days: number; periods: number; taken?: Array<{ teacherId: string | null; weekday: number; period: number }>; maxMs?: number }): AutoResult {
  const busy = new Set((options.taken ?? []).filter((slot) => slot.teacherId).map((slot) => `${slot.teacherId}:${slot.weekday}:${slot.period}`));
  const until = Date.now() + (options.maxMs ?? 2500);
  let best = attempt(classes, options.days, options.periods, busy, 1);
  for (let seed = 2; seed <= 400 && best.cost > 0 && Date.now() < until; seed += 1) {
    const next = attempt(classes, options.days, options.periods, busy, seed);
    if (next.cost < best.cost) best = next;
  }
  return { slots: best.slots.map((slot) => ({ ...slot, subject: CODE[slot.subject] ?? slot.subject })), missing: best.missing };
}
