/**
 * Plain helpers for the lesson plan built from a school's PDF textbook. No database and no
 * network here, so everything is easy to test: the list of our own 3D scenes the reader may
 * pick from, cleaning what the reader sends back, and splitting topics by school quarters.
 */

/** Our own 3D scenes, as "scene:mode" codes, with what each one shows (the reader picks one). */
export const SCENE_CATALOG: Array<[string, string]> = [
  ["lab:safety", "lab safety rules"], ["lab:equipment", "lab equipment"], ["lab:method", "scientific method, experiment steps"],
  ["measure:length", "measuring length"], ["measure:area", "measuring area"], ["measure:mass", "measuring mass, scales"], ["measure:units", "units of measurement, SI"],
  ["motion:speed", "speed, distance, time"], ["motion:graph", "motion graphs"], ["motion:relative", "relative motion"],
  ["forces:arrows", "forces as arrows, resultant force"], ["forces:friction", "friction"], ["forces:air", "air resistance"], ["forces:spring", "spring, elastic force, weight"], ["forces:work", "work, energy, power, simple machines"],
  ["solar:system", "solar system, planets"], ["solar:moon", "the Moon, phases, eclipses"], ["solar:stars", "stars, galaxies"],
  ["pendulum", "pendulum, oscillations, period"], ["circuit", "electric circuit, current, voltage"], ["collision", "collisions, momentum, Newton's laws"],
  ["particles:states", "states of matter"], ["particles:heat", "heating, melting, boiling"], ["particles:dissolve", "dissolving"], ["particles:density", "density"], ["particles:metals", "metals, metal structure"], ["particles:atoms", "atoms, elements, molecules"],
  ["molecule:h2o", "water molecule"], ["molecule:co2", "carbon dioxide molecule"], ["molecule:nacl", "salt, ionic crystal"], ["molecule:hcl", "hydrochloric acid"], ["molecule:naoh", "sodium hydroxide, alkali"], ["molecule:h2", "hydrogen"],
  ["reaction:h2+o2", "reaction of hydrogen and oxygen, chemical reactions"], ["reaction:hcl+naoh", "neutralisation, acid + alkali"],
  ["ph:scale", "pH scale, acids and alkalis"], ["ph:indicators", "indicators"],
  ["mixtures:mix", "mixtures"], ["mixtures:separate", "separating mixtures, filtering"], ["mixtures:solubility", "solubility"], ["mixtures:compare", "pure substances vs mixtures"],
  ["cell:animal", "animal cell"], ["cell:plant", "plant cell"], ["cell:specialized", "specialised cells"], ["cell:tissue", "tissues"], ["cell:organs", "organs and organ systems"],
  ["body:skeleton", "human skeleton"], ["body:muscles", "muscles, movement"],
  ["classify:kingdoms", "kingdoms of living things"], ["classify:species", "species"], ["classify:plants", "plant classification"], ["classify:animals", "animal classification"], ["classify:variation", "variation, heredity"],
  ["microbes:types", "microorganisms, bacteria, fungi, viruses"], ["microbes:disease", "diseases, hygiene, immunity"], ["microbes:food", "microbes in food"], ["microbes:decay", "decay, decomposers"], ["microbes:pasteur", "Pasteur, history of microbiology"],
  ["foodweb:web", "food chains and webs, ecosystems"], ["foodweb:energy", "energy in ecosystems"], ["foodweb:adapt", "adaptation"], ["foodweb:human", "human impact on nature"], ["foodweb:protect", "protecting nature"],
  ["leaf:light", "photosynthesis, light"], ["leaf:water", "water in plants, transpiration"],
  ["factors:gcd", "divisors, greatest common divisor, prime numbers"], ["factors:lcm", "multiples, least common multiple"],
  ["numberline:integers", "integers, negative numbers"], ["numberline:add", "adding and subtracting numbers"], ["numberline:multiply", "multiplying and dividing numbers"], ["numberline:rounding", "rounding"], ["numberline:estimate", "estimating"], ["numberline:real", "rational and real numbers"],
  ["balance:equation", "linear equations"], ["balance:brackets", "expanding brackets"], ["balance:simplify", "simplifying expressions"], ["balance:factor", "factorising"], ["balance:fraction", "fractions, ratio, proportion"], ["balance:word", "word problems with equations"],
  ["geometry:basics", "points, lines, segments"], ["geometry:angles", "angles"], ["geometry:parallel", "parallel and perpendicular lines"], ["geometry:triangle", "triangles"], ["geometry:quad", "quadrilaterals"], ["geometry:polygon", "polygons"], ["geometry:build", "geometric constructions"],
  ["solid:cube", "cube, volume, surface area"], ["solid:prism", "prism, cuboid volume"], ["solid:pyramid", "pyramid"], ["solid:cylinder", "cylinder"], ["solid:cone", "cone"], ["solid:sphere", "sphere, ball"],
];
const SCENE_CODES = new Set(SCENE_CATALOG.map(([code]) => code));

export type PlanScene =
  | { kind: "own"; scene: string; mode?: string }
  | { kind: "molecule"; id: string }
  | { kind: "reaction"; a: string; b: string }
  | { kind: "pendulum" } | { kind: "circuit" } | { kind: "collision" }
  | { kind: "solid"; solid: string };

/** "cell:plant" → the scene object the site draws; anything not in the catalog → null. */
export function sceneFromCode(value: unknown): PlanScene | null {
  const code = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!SCENE_CODES.has(code)) return null;
  const [head, tail] = code.split(":");
  if (head === "pendulum" || head === "circuit" || head === "collision") return { kind: head };
  if (head === "molecule") return { kind: "molecule", id: tail! };
  if (head === "reaction") { const [a, b] = tail!.split("+"); return { kind: "reaction", a: a!, b: b! }; }
  if (head === "solid") return { kind: "solid", solid: tail! };
  return { kind: "own", scene: head!, mode: tail };
}

export type PlanTask = { q: string; a: string };
export type PlanTest = { q: string; choices: string[]; correct: number };
export type PlanTopic = {
  key: string; n: number; code: string; title: string; chapter: string;
  /** Page of the PDF (1 = the first page of the file). */
  page: number; hours: number; quarter: number; week: number;
  ready: boolean;
  essence: string; facts: string[]; hook: string; life: string;
  scene: PlanScene | null; sceneHint: string;
  tasks: PlanTask[]; test: PlanTest[]; homework: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, max: number) => (typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/g, " ").trim().slice(0, max) : "");
const list = (value: unknown) => (Array.isArray(value) ? value : []);

/** Reads JSON the reader sent back (it sometimes wraps it in ``` fences). */
export function parseJson(raw: string | null): unknown {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(trimmed); } catch { return null; }
}

/**
 * The table of contents → topics in book order. Keys are stable (`sb<book>-<n>`), so the class
 * progress marks stay when the topics are filled in later.
 */
export function readOutline(raw: unknown, bookId: string, pages: number): PlanTopic[] {
  const source = isRecord(raw) ? list(raw.topics) : list(raw);
  const prefix = `sb${bookId.replace(/-/g, "").slice(0, 10)}`;
  const topics: PlanTopic[] = [];
  for (const item of source) {
    if (!isRecord(item)) continue;
    const title = text(item.title, 160);
    if (title.length < 2) continue;
    const page = Math.round(Number(item.page));
    const hours = Math.round(Number(item.hours));
    topics.push({
      key: `${prefix}-${topics.length + 1}`, n: topics.length + 1,
      // The site writes the «§» sign itself: a code that already has it would show it twice.
      code: text(item.code, 12).replace(/^[§\s]+/, "") || String(topics.length + 1), title, chapter: text(item.chapter, 160),
      page: Number.isFinite(page) && page >= 1 && (!pages || page <= pages) ? page : 0,
      hours: Number.isFinite(hours) && hours >= 1 && hours <= 6 ? hours : 1,
      quarter: 1, week: 1, ready: false,
      essence: "", facts: [], hook: "", life: "", scene: null, sceneHint: "", tasks: [], test: [], homework: "",
    });
    if (topics.length >= 160) break;
  }
  return topics;
}

/**
 * Lessons of an Uzbek school year by quarter (weeks): 1st ≈ 8, 2nd ≈ 8, 3rd ≈ 10, 4th ≈ 8.
 * Topics go one after another, `lessonsPerWeek` lessons a week. A book longer than the year is
 * squeezed into the school weeks; a short one simply ends earlier.
 */
export const QUARTER_WEEKS = [8, 8, 10, 8];

export type SchoolYear = { quarters: Array<{ start: string; end: string }>; holidays: Array<{ from: string; to: string }> };

/**
 * School weeks of each quarter from the school's own calendar: the weekdays (Mon–Fri) of the
 * quarter without the holidays and days off, five days = one week. No calendar → the usual year.
 */
export function quarterWeeks(year: SchoolYear | null | undefined): number[] {
  if (!year || !Array.isArray(year.quarters) || year.quarters.length !== 4) return QUARTER_WEEKS;
  const DAY = 86400000;
  const off = (year.holidays ?? []).map((item) => [Date.parse(`${item.from}T00:00:00Z`), Date.parse(`${item.to}T00:00:00Z`)] as const);
  const weeks = year.quarters.map((quarter) => {
    const start = Date.parse(`${quarter.start}T00:00:00Z`);
    const end = Date.parse(`${quarter.end}T00:00:00Z`);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
    let days = 0;
    for (let at = start; at <= end; at += DAY) {
      const weekday = new Date(at).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      if (off.some(([from, to]) => at >= from && at <= to)) continue;
      days += 1;
    }
    return Math.max(1, Math.round(days / 5));
  });
  return weeks.some((value) => value === 0) ? QUARTER_WEEKS : weeks;
}

export function placeByQuarters<T extends { hours: number; quarter: number; week: number }>(topics: T[], lessonsPerWeek: number, weeksOfQuarters: number[] = QUARTER_WEEKS): T[] {
  const perWeek = Math.min(10, Math.max(1, Math.round(lessonsPerWeek) || 1));
  const weeks = weeksOfQuarters.length === 4 ? weeksOfQuarters : QUARTER_WEEKS;
  const yearWeeks = weeks.reduce((sum, value) => sum + value, 0);
  const totalHours = topics.reduce((sum, item) => sum + item.hours, 0);
  const squeeze = totalHours / perWeek > yearWeeks ? yearWeeks / (totalHours / perWeek) : 1;
  let before = 0;
  for (const topic of topics) {
    const week = Math.min(yearWeeks - 1, Math.floor((before / perWeek) * squeeze));
    let quarter = 0;
    let start = 0;
    while (quarter < 3 && week >= start + weeks[quarter]!) { start += weeks[quarter]!; quarter += 1; }
    topic.quarter = quarter + 1;
    topic.week = week + 1;
    before += topic.hours;
  }
  return topics;
}

/** One subject written in different ways (slug, Uzbek, Russian, English) → the same group. */
const SUBJECT_GROUPS: string[][] = [
  ["physics", "fizika", "физика"],
  ["chemistry", "kimyo", "химия"],
  ["biology", "biologiya", "биология"],
  ["math", "mathematics", "matematika", "математика", "algebra", "алгебра", "geometry", "geometriya", "геометрия"],
  ["informatics", "computer science", "informatika", "информатика"],
  ["geography", "geografiya", "география"],
  ["history", "tarix", "история"],
  ["english", "english language", "ingliz tili", "английский язык", "английский"],
  ["native language", "ona tili", "родной язык"],
  ["uzbek", "uzbek language", "o‘zbek tili", "o'zbek tili", "узбекский язык", "узбекский"],
  ["russian", "russian language", "rus tili", "русский язык", "русский"],
  ["literature", "adabiyot", "литература"],
];
/** True when two subject names mean the same subject. */
export function sameSubject(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (!x || !y) return false;
  if (x === y) return true;
  // Mathematics, algebra and geometry are taught from different books: match exact names first.
  const group = SUBJECT_GROUPS.find((items) => items.includes(x));
  return Boolean(group && group.includes(y));
}

/** The right answer is put in a random place: the reader tends to write it first. */
export function shuffleChoices(item: PlanTest, random: () => number = Math.random): PlanTest {
  const order = item.choices.map((choice, index) => ({ choice, index, at: random() })).sort((a, b) => a.at - b.at);
  return { q: item.q, choices: order.map((entry) => entry.choice), correct: order.findIndex((entry) => entry.index === item.correct) };
}

/** A test question about the book itself (its author, pages) instead of the topic. */
const ABOUT_THE_BOOK = /(автор|author|muallif)[\s\S]{0,60}(учебник|книг|book|darslik|kitob)|(учебник|книг|book|darslik|kitob)[\s\S]{0,60}(автор|author|muallif)|страниц|\bpage\b|\bsahifa|\bbet(da|ida|i)?\b/i;

/** The reader's details for one topic, merged into it; returns false when nothing usable came back. */
export function fillTopic(topic: PlanTopic, raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  const essence = text(raw.essence, 1600);
  const tasks = list(raw.tasks).filter(isRecord).map((item) => ({ q: text(item.q, 400), a: text(item.a, 400) })).filter((item) => item.q && item.a).slice(0, 6);
  const test = list(raw.test).filter(isRecord).map((item) => {
    const choices = list(item.choices).map((choice) => text(choice, 200)).filter(Boolean).slice(0, 4);
    const correct = Math.round(Number(item.correct));
    return { q: text(item.q, 400), choices, correct };
  }).filter((item) => item.q && !ABOUT_THE_BOOK.test(item.q) && item.choices.length >= 2 && item.correct >= 0 && item.correct < item.choices.length && new Set(item.choices).size === item.choices.length)
    .slice(0, 5).map((item) => shuffleChoices(item));
  if (essence.length < 20 && tasks.length === 0 && test.length === 0) return false;
  topic.essence = essence;
  topic.facts = list(raw.facts).map((item) => text(item, 300)).filter(Boolean).slice(0, 4);
  topic.hook = text(raw.hook, 300);
  topic.life = text(raw.life, 400);
  topic.scene = sceneFromCode(raw.scene);
  topic.sceneHint = topic.scene ? text(raw.sceneHint, 300) : "";
  topic.tasks = tasks;
  topic.test = test;
  topic.homework = text(raw.homework, 600);
  topic.ready = true;
  return true;
}

/** Text written in English (the reader sometimes slips into it when the book's language differs). */
export function looksEnglish(value: string): boolean {
  const words = value.toLowerCase().match(/[a-z']+/g) ?? [];
  if (words.length < 8) return false;
  const common = new Set(["the", "is", "are", "of", "and", "to", "in", "that", "with", "for", "a", "an", "this", "by", "which", "can", "be", "it"]);
  return words.filter((word) => common.has(word)).length / words.length > 0.15;
}

// Russian written in Latin letters (the reader slips into it for Uzbek when the book is Russian).
const RUSSIAN_IN_LATIN = new Set(["eto", "chto", "dlya", "yavlyaetsya", "yavlyayutsya", "kotoryy", "kotoraya", "kotorye", "takzhe", "ili", "kak", "nauka", "izuchaet", "stranica", "stranitsa", "reshit", "nomer", "zadanie", "vopros", "otvet", "mozhno", "nuzhno", "budet", "ochen", "esli", "pri", "ego", "ikh", "svoystva"]);

/** Text that is not in the language the director chose (English, or Russian for an Uzbek book and back). */
export function wrongLanguage(value: string, language: string): boolean {
  const cyrillic = (value.match(/[а-яё]/gi) ?? []).length;
  const latin = (value.match(/[a-z]/gi) ?? []).length;
  if (cyrillic + latin < 30) return false;
  if (language === "ru") return latin > cyrillic * 1.5;
  if (cyrillic > (cyrillic + latin) * 0.2) return true;
  if (language === "en") return false;
  if (looksEnglish(value)) return true;
  const words = value.toLowerCase().match(/[a-z']+/g) ?? [];
  return words.length >= 8 && words.filter((word) => RUSSIAN_IN_LATIN.has(word)).length / words.length > 0.05;
}

/**
 * Merges one answer into a topic, the way a plan step does it. A topic comes back weak (fewer than
 * 5 test questions, or not in the chosen language) is asked once more; after the
 * second answer whatever came is kept (the director can correct it). Returns true when it is done.
 */
export type StepTopic = PlanTopic & { tried?: boolean; fails?: number };

/** The next topics to prepare: two at a time, one at a time once a topic went without an answer twice. */
export function nextBatch(topics: StepTopic[], size: number): StepTopic[] {
  const waiting = topics.filter((topic) => !topic.ready);
  return (waiting[0]?.fails ?? 0) >= 2 ? waiting.slice(0, 1) : waiting.slice(0, size);
}

/**
 * The reader gave no answer for these topics. A topic asked alone that still gets none after 5 tries
 * keeps its title only, so the plan always finishes (the director can fill it in). Returns true
 * when a topic was closed that way.
 */
export function noAnswer(batch: StepTopic[]): boolean {
  let closed = false;
  for (const topic of batch) {
    topic.fails = (topic.fails ?? 0) + 1;
    if (batch.length === 1 && topic.fails >= 5) { topic.ready = true; delete topic.fails; delete topic.tried; closed = true; }
  }
  return closed;
}

export function applyAnswer(topic: StepTopic, raw: unknown, language: string): boolean {
  const filled = fillTopic(topic, raw);
  if (filled) delete topic.fails;
  const good = filled && topic.essence.length >= 20 && Boolean(topic.homework) && topic.test.length >= 5 && ![topic.essence, topic.homework, topic.test.map((question) => question.q).join(" ")].some((part) => wrongLanguage(part, language));
  if (good || topic.tried) { topic.ready = true; delete topic.tried; return true; }
  topic.ready = false;
  topic.tried = true;
  return false;
}

/** Counts PDF pages from the file itself (each page object is "/Type /Page"). Rough, but needs no library. */
export function countPdfPages(pdf: Buffer): number {
  const found = pdf.toString("latin1").match(/\/Type\s*\/Page(?![a-zA-Z])/g);
  return found ? found.length : 0;
}

const LANGUAGE_NAME: Record<string, string> = {
  uz: "the Uzbek language (o'zbek tili) in Latin script — real Uzbek words, never Russian words written in Latin letters",
  ru: "Russian in Cyrillic script",
  en: "English",
};
export const languageName = (code: string) => LANGUAGE_NAME[code] ?? LANGUAGE_NAME.uz!;

export function outlinePrompt(book: { title: string; subject: string; grade: number | null; language: string }): string {
  return [
    `This PDF is a school textbook: "${book.title}"${book.subject ? `, subject ${book.subject}` : ""}${book.grade ? `, grade ${book.grade}` : ""}.`,
    "Read its table of contents and the book itself, and list every lesson topic (paragraph) in the order of the book.",
    "Skip the cover, foreword, answers and index. Do not invent topics that are not in the book.",
    "Write each title exactly as it is printed in the book, in the book's own language and script: do not translate or transliterate it.",
    "Also read the cover: the real title of the book, its subject (one English word such as physics, chemistry, biology, math, algebra, geometry, history, geography, informatics, english, russian, uzbek, literature, native language) and its grade.",
    'Return JSON only: {"book":{"title":"title on the cover","subject":"...","grade":<number or null>},"topics":[{"code":"§ number like 1.2 or 5","title":"...","chapter":"chapter or section name","page":<the page NUMBER OF THE PDF FILE where the topic starts, counting the first page of the file as 1>,"hours":<lessons usually given to this topic, 1 or 2>}]}',
  ].join("\n");
}

export function topicsPrompt(book: { title: string; language: string; grade: number | null }, topics: PlanTopic[]): string {
  return [
    `This PDF is the school textbook "${book.title}"${book.grade ? ` for grade ${book.grade}` : ""}. Prepare lessons for the topics below, using what the book says on those pages.`,
    `Write every text (essence, facts, hook, life, tasks, test, homework, sceneHint) in ${languageName(book.language)}, simply, for pupils of this age, even where the book is in another language.${book.language === "en" ? "" : " Never write in English."}`,
    "For each topic give:",
    "- essence: 3-5 short sentences, the main idea in plain words;",
    "- facts: 2-3 interesting facts linked to the topic;",
    "- hook: one question the teacher asks to open the lesson;",
    "- life: where this is met in everyday life (1-2 sentences);",
    "- tasks: 3-4 questions or exercises on the topic, from the book's own questions where possible, each with a short correct answer {q,a};",
    "- test: exactly 6 multiple-choice questions about what the topic teaches (never about the book itself, its author or pages) {q, choices: 4 different options, correct: index 0-3 of the right one}; only one option is right; put the right option in different places;",
    "- homework: one clear homework task (an exercise from the book with its number if there is one);",
    `- scene: the code of the ONE 3D scene below that best shows this topic, or "" if none fits well. Scenes: ${SCENE_CATALOG.map(([code, about]) => `${code} (${about})`).join("; ")};`,
    "- choose a scene only when it really shows this topic's main idea; otherwise \"\" (topics about science in general, research methods, a scientist's qualities or technology get \"\");",
    "- sceneHint: one sentence telling the pupil what to try in that scene.",
    'Return JSON only: {"topics":[{"n":<n>,"essence":"...","facts":["..."],"hook":"...","life":"...","tasks":[{"q":"...","a":"..."}],"test":[{"q":"...","choices":["...","...","...","..."],"correct":<index 0-3 of the right choice>}],"homework":"...","scene":"...","sceneHint":"..."}]}',
    "Topics:",
    ...topics.map((topic) => `n=${topic.n}: §${topic.code} ${topic.title}${topic.page ? ` (PDF page ${topic.page})` : ""}`),
  ].join("\n");
}

/** What the reader saw on the cover: the real title, subject and grade of the PDF. */
export type BookFacts = { title: string; subject: string; grade: number | null };
export function readBookFacts(raw: unknown): BookFacts | null {
  const book = isRecord(raw) && isRecord(raw.book) ? raw.book : null;
  if (!book) return null;
  const grade = Math.round(Number(book.grade));
  return { title: text(book.title, 160), subject: text(book.subject, 60).toLowerCase(), grade: Number.isInteger(grade) && grade >= 1 && grade <= 11 ? grade : null };
}

/**
 * True when the PDF is clearly another book than the director said: another subject, or a grade
 * two or more away. Unknown facts never block (the cover may be a scan without text).
 */
export function wrongBook(facts: BookFacts | null, book: { subject: string; grade: number | null }): boolean {
  if (!facts) return false;
  if (facts.subject && book.subject && !sameSubject(facts.subject, book.subject)) {
    // Mathematics covers algebra and geometry books too.
    const math = ["math", "mathematics", "matematika", "математика", "algebra", "алгебра", "geometry", "geometriya", "геометрия"];
    const both = math.includes(facts.subject) && math.includes(book.subject.trim().toLowerCase());
    if (!both && SUBJECT_GROUPS.some((group) => group.includes(facts.subject))) return true;
  }
  return Boolean(facts.grade && book.grade && Math.abs(facts.grade - book.grade) >= 2);
}

/**
 * The director (or deputy) corrects one prepared topic by hand: its title, the main idea, the
 * questions, the test, the homework or the 3D scene. Only the fields sent change. Returns an error
 * text when something is wrong.
 */
export function editTopic(topic: PlanTopic, raw: unknown): string | null {
  if (!isRecord(raw)) return "Nothing to change.";
  if (raw.title !== undefined) { const value = text(raw.title, 160); if (value.length < 2) return "Write the topic title."; topic.title = value; }
  if (raw.essence !== undefined) topic.essence = text(raw.essence, 1600);
  if (raw.homework !== undefined) topic.homework = text(raw.homework, 600);
  if (raw.hook !== undefined) topic.hook = text(raw.hook, 300);
  if (raw.tasks !== undefined) topic.tasks = list(raw.tasks).filter(isRecord).map((item) => ({ q: text(item.q, 400), a: text(item.a, 400) })).filter((item) => item.q && item.a).slice(0, 6);
  if (raw.test !== undefined) {
    const test: PlanTest[] = [];
    for (const item of list(raw.test)) {
      if (!isRecord(item)) continue;
      const choices = list(item.choices).map((choice) => text(choice, 200)).filter(Boolean).slice(0, 4);
      const correct = Math.round(Number(item.correct));
      const q = text(item.q, 400);
      if (!q) continue;
      if (choices.length < 2 || new Set(choices).size !== choices.length) return "Each test question needs at least 2 different answers.";
      if (!(correct >= 0 && correct < choices.length)) return "Mark the right answer of each question.";
      test.push({ q, choices, correct });
    }
    topic.test = test.slice(0, 8);
  }
  if (raw.scene !== undefined) {
    if (raw.scene === "" || raw.scene === null) { topic.scene = null; topic.sceneHint = ""; }
    else { const scene = sceneFromCode(raw.scene); if (!scene) return "Unknown 3D scene."; topic.scene = scene; }
  }
  if (raw.sceneHint !== undefined && topic.scene) topic.sceneHint = text(raw.sceneHint, 300);
  topic.ready = true;
  return null;
}

/** "cell:plant" back from a scene object (for the edit form). */
export function sceneCode(scene: PlanScene | null): string {
  if (!scene) return "";
  switch (scene.kind) {
    case "own": return scene.mode ? `${scene.scene}:${scene.mode}` : scene.scene;
    case "molecule": return `molecule:${scene.id}`;
    case "reaction": return `reaction:${scene.a}+${scene.b}`;
    case "solid": return `solid:${scene.solid}`;
    default: return scene.kind;
  }
}
