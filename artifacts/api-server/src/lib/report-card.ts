/*
 * The 100-point system of grades 5–11 (order No. 1-mh of 4 February 2025, registered 2117-2):
 *   10 — the average of the ordinary marks (1–10) of the quarter;
 *   50 — «БСБ», the works after a chapter: 1 a quarter for 1–2 lessons a week, 2 for 3–4, 3 for 5 and more;
 *   40 — «ЧСБ», the work at the end of the quarter.
 * 86–100 → 5, 66–85 → 4, 30–65 → 3, 0–29 → 2. The order does not say how several БСБ make 50 points:
 * here it is all their points together out of all their possible points, so a bigger work weighs more.
 * The year is the average of the quarters. Pure functions, no database.
 */
export type Quarter = { start: string; end: string };
export type WorkKind = "bsb" | "chsb";
export type Work = { kind: WorkKind; max: number; points: number | null };
export type QuarterResult = {
  formative: number | null; marks: number;
  bsb: number | null; chsb: number | null;
  /** Rounded sum, only when the quarter is complete. */
  total: number | null; five: number | null;
  /** The part of the possible points earned so far, in percent (before the quarter is complete). */
  sofar: number | null;
};

const round1 = (value: number) => Math.round(value * 10) / 10;
export const toFive = (total: number): 2 | 3 | 4 | 5 => (total >= 86 ? 5 : total >= 66 ? 4 : total >= 30 ? 3 : 2);
/** How many БСБ the order asks for in a quarter. */
export const plannedBsb = (lessonsPerWeek: number) => (lessonsPerWeek >= 5 ? 3 : lessonsPerWeek >= 3 ? 2 : 1);
/** The most points a retake without a good reason can give. */
export const retakeCap = (max: number) => Math.floor((max * 65) / 100);
export const MIN_FORMATIVE = 4;

/** The school year of a date by its first calendar year (it starts in September; August belongs to the new one). */
export const schoolYearOf = (date: string) => Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) >= 8 ? 0 : 1);

/** The school's own quarters of this year, or the usual ones. */
export function quartersOf(year: number, own?: Quarter[] | null): Quarter[] {
  if (own?.length === 4 && schoolYearOf(own[0]!.start) === year) return own;
  return [
    { start: `${year}-09-02`, end: `${year}-10-31` },
    { start: `${year}-11-09`, end: `${year}-12-27` },
    { start: `${year + 1}-01-12`, end: `${year + 1}-03-20` },
    { start: `${year + 1}-03-30`, end: `${year + 1}-05-25` },
  ];
}
/** The quarter (1–4) that runs on the date; during holidays, the one that has just ended. */
export function quarterAt(quarters: Quarter[], date: string): number {
  let found = 1;
  quarters.forEach((quarter, index) => { if (date >= quarter.start) found = index + 1; });
  return found;
}
/** Marks of the holidays count for the quarter before them, so no mark is lost. */
export function quarterSpan(quarters: Quarter[], quarter: number, year: number): { from: string; to: string } {
  const next = quarters[quarter];
  const before = next ? new Date(Date.parse(`${next.start}T12:00:00Z`) - 86400000).toISOString().slice(0, 10) : `${year + 1}-07-31`;
  return { from: quarter === 1 ? `${year}-08-01` : quarters[quarter - 1]!.start, to: before };
}

export function quarterResult(marks: number[], works: Work[]): QuarterResult {
  const exact = marks.length ? marks.reduce((sum, mark) => sum + mark, 0) / marks.length : null;
  const bsbWorks = works.filter((work) => work.kind === "bsb");
  const done = bsbWorks.filter((work) => work.points !== null);
  const bsbExact = done.length ? (done.reduce((sum, work) => sum + work.points!, 0) / done.reduce((sum, work) => sum + work.max, 0)) * 50 : null;
  const last = works.find((work) => work.kind === "chsb");
  const chsbExact = last && last.points !== null ? (last.points / last.max) * 40 : null;
  // Every work the teacher has set must have a result: a missed one waits for the retake.
  const complete = bsbWorks.length > 0 && done.length === bsbWorks.length && chsbExact !== null;
  const earned = (exact ?? 0) + (bsbExact ?? 0) + (chsbExact ?? 0);
  const possible = (exact === null ? 0 : 10) + (bsbExact === null ? 0 : 50) + (chsbExact === null ? 0 : 40);
  const total = complete ? Math.round(round1(earned)) : null;
  return {
    formative: exact === null ? null : round1(exact), marks: marks.length,
    bsb: bsbExact === null ? null : round1(bsbExact), chsb: chsbExact === null ? null : round1(chsbExact),
    total, five: total === null ? null : toFive(total),
    sofar: total === null && possible ? Math.round((earned / possible) * 100) : null,
  };
}

/** Average of the finished quarters. */
export function yearResult(totals: Array<number | null>): { total: number; five: number; quarters: number } | null {
  const known = totals.filter((total): total is number => total !== null);
  if (!known.length) return null;
  const total = Math.round(known.reduce((sum, value) => sum + value, 0) / known.length);
  return { total, five: toFive(total), quarters: known.length };
}

/**
 * How many points of the ЧСБ (out of `max`) give a 5, a 4 and a 3, if the rest stays as it is now.
 * null in a line = not reachable any more. Nothing before the first БСБ: it would be a guess.
 */
export function forecast(marks: number[], works: Work[]): { max: number; need: Array<{ five: 5 | 4 | 3; points: number | null }> } | null {
  const chsb = works.find((work) => work.kind === "chsb");
  const others = works.filter((work) => work.kind === "bsb" && work.points !== null);
  if (!others.length || !marks.length || (chsb && chsb.points !== null)) return null;
  const max = chsb?.max ?? 40;
  const least = (goal: 5 | 4 | 3) => {
    for (let points = 0; points <= max; points += 1) {
      const result = quarterResult(marks, [...others, { kind: "chsb", max, points }]);
      if (result.five !== null && result.five >= goal) return points;
    }
    return null;
  };
  return { max, need: ([5, 4, 3] as const).map((five) => ({ five, points: least(five) })) };
}
