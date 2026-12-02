/**
 * Pure helpers of the class setup (the director's step-by-step class wizard).
 * Kept free of database access so they are cheap to test.
 */

export type TeachLanguage = "uz" | "ru";

/** "uz" / "ru"; anything else is not a language of instruction. */
export function readTeachLanguage(value: unknown): TeachLanguage | null {
  return value === "uz" || value === "ru" ? value : null;
}

/**
 * The class name from its grade and letter: 7 + "а" → "7-А". The letter is one or two
 * letters (Latin or Cyrillic) or empty; a grade is 1…11.
 */
export function classNameOf(grade: unknown, letter: unknown): string | null {
  const number = typeof grade === "number" ? grade : typeof grade === "string" ? Number.parseInt(grade, 10) : Number.NaN;
  if (!Number.isInteger(number) || number < 1 || number > 11) return null;
  const raw = typeof letter === "string" ? letter.trim() : "";
  if (!raw) return String(number);
  if (!/^[\p{L}‘’'ʻ]{1,3}$/u.test(raw)) return null;
  return `${number}-${raw.toLocaleUpperCase("ru-RU")}`;
}

/** The academic year a class is created in: from August on it is this year, before that last year. */
export function academicYearOf(now: Date): string {
  return String(now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1);
}

/** A subject name as typed: trimmed, 2…40 characters. */
export function readSubject(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text.length >= 2 && text.length <= 40 ? text : null;
}
