/**
 * Full check of «Prepare lessons» on a real PDF, the way the site does it, without the database:
 * upload → contents (with the cover check) → every topic, 3 per step, each step timed against the
 * 60 s limit, retries with pauses like the director's page. Then every topic is checked.
 *   GEMINI_API_KEY=… node try-full-plan.ts <book.pdf> <subject> <grade> [uz|ru|en] [report.json]
 * Exit code 0 only when the whole book is prepared and every check passes. The key is never printed.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyAnswer, nextBatch, noAnswer, countPdfPages, sceneCode, wrongLanguage, outlinePrompt, parseJson, placeByQuarters, readBookFacts, readOutline, topicsPrompt, wrongBook, type StepTopic } from "./src/lib/book-plan.ts";
import { askAboutPdf, bookReaderReady, dailyLimitReached, uploadPdf } from "./src/lib/book-reader.ts";

const [file, subject = "", gradeArg = "7", language = "uz", reportFile] = process.argv.slice(2);
if (!file || !subject || !bookReaderReady()) {
  console.error("Usage: GEMINI_API_KEY=… node try-full-plan.ts <book.pdf> <subject> <grade> [uz|ru|en] [report.json]");
  process.exit(2);
}
const STEP_LIMIT_MS = 55_000;
const MAX_FAILS = 8;
const grade = Number(gradeArg) || null;
const pdf = readFileSync(file);
const pages = countPdfPages(pdf);
const book = { title: `${subject} ${grade ?? ""}`.trim(), subject, grade, language };
const steps: Array<{ kind: string; ms: number; ok: boolean; note?: string }> = [];
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, process.env.FAST_SLEEP ? 10 : ms));
const pause = (fails: number) => Math.min(90_000, 6_000 * 2 ** (fails - 1));

async function timed<T>(kind: string, run: () => Promise<T>, ok: (value: T) => boolean, note?: (value: T) => string): Promise<T> {
  const started = Date.now();
  const value = await run();
  const ms = Date.now() - started;
  steps.push({ kind, ms, ok: ok(value), ...(note ? { note: note(value) } : {}) });
  console.log(`${kind.padEnd(10)} ${(ms / 1000).toFixed(1).padStart(5)} s ${ok(value) ? "ok" : "FAIL"}${note ? " " + note(value) : ""}`);
  return value;
}

const problems0: string[] = [];
let fails = 0;
let stored: { uri: string } | null = null;
while (!stored) {
  stored = await timed("upload", () => uploadPdf(pdf, `${book.title}.pdf`), Boolean);
  if (!stored && ++fails >= MAX_FAILS) { console.error("Upload kept failing"); process.exit(1); }
  if (!stored) await sleep(pause(fails));
}

let topics: StepTopic[] = [];
let facts: ReturnType<typeof readBookFacts> = null;
fails = 0;
while (topics.length === 0) {
  const answer = await timed("outline", () => askAboutPdf(stored!.uri, outlinePrompt(book), 24000), (value) => Boolean(value.text));
  const parsed = parseJson(answer.text);
  facts = readBookFacts(parsed);
  if (wrongBook(facts, book)) { console.log(`WRONG BOOK: ${JSON.stringify(facts)}`); break; }
  topics = placeByQuarters(readOutline(parsed, "00000000-0000-0000-0000-000000000000", pages), 2);
  if (topics.length) break;
  if (answer.text) { console.error("An answer came but without topics"); break; }
  if (dailyLimitReached()) { console.error("DAILY LIMIT of the key is used up: stopping (not a code problem)"); problems0.push("daily limit"); break; }
  if (++fails >= MAX_FAILS) { console.error("Contents kept failing"); break; }
  await sleep(pause(fails));
}
console.log(`cover: ${JSON.stringify(facts)}; pages ${pages}; topics ${topics.length}`);

const rawCorrect: number[] = [];
fails = 0;
while (topics.length && topics.some((topic) => !topic.ready)) {
  const batch = nextBatch(topics, Number(process.env.TOPICS_PER_STEP ?? 2));
  const answer = await timed("topics", () => askAboutPdf(stored!.uri, topicsPrompt(book, batch), 12000), (value) => Boolean(value.text), () => `§${batch.map((topic) => topic.n).join(",")}`);
  const raw = parseJson(answer.text) as { topics?: unknown[] } | unknown[] | null;
  const answers = Array.isArray(raw) ? raw : Array.isArray(raw?.topics) ? raw.topics : [];
  if (answers.length === 0) {
    if (dailyLimitReached()) { console.error("DAILY LIMIT of the key is used up: stopping (not a code problem)"); problems0.push("daily limit"); break; }
    if (noAnswer(batch)) { fails = 0; console.log(`  §${batch[0]!.n} kept without an answer: title only`); continue; }
    if (++fails >= MAX_FAILS) { console.error("Topics kept failing (the director's page stops here and waits for «Продолжить»)"); break; }
    await sleep(pause(fails));
    continue;
  }
  fails = 0;
  for (const topic of batch) {
    const item = answers.find((entry) => typeof entry === "object" && entry !== null && Number((entry as { n?: unknown }).n) === topic.n) as { test?: Array<{ correct?: unknown }> } | undefined;
    for (const question of item?.test ?? []) rawCorrect.push(Number(question.correct));
    applyAnswer(topic, item, language);
  }
}

// Checks of every topic.
const offTopic = /автор|author|muallif|страниц|\bpage|\bbet\b|betida|учебник[аеу]? (написал|издан)|darslik(ni|ning)? (muallif|yozgan)|kitob(ning)? muallif/i;
const problems: string[] = [...problems0];
for (const topic of topics) {
  const where = `§${topic.n} «${topic.title}»`;
  if (!topic.essence || topic.essence.length < 20) problems.push(`${where}: no main idea`);
  if (!topic.homework) problems.push(`${where}: no homework`);
  if ([topic.essence, topic.homework, topic.test.map((question) => question.q).join(" ")].some((part) => wrongLanguage(part, language))) problems.push(`${where}: not in ${language}: «${topic.essence.slice(0, 80)}»`);
  if (topic.tasks.length === 0) problems.push(`${where}: no questions`);
  if (topic.test.length !== 5) problems.push(`${where}: test has ${topic.test.length} questions, not 5`);
  for (const question of topic.test) if (offTopic.test(question.q)) problems.push(`${where}: off-topic question «${question.q}»`);
}
const slow = steps.filter((step) => step.ms > STEP_LIMIT_MS);
for (const step of slow) problems.push(`${step.kind} step took ${(step.ms / 1000).toFixed(0)} s (limit 60 s)`);
const positions = [0, 1, 2, 3].map((index) => rawCorrect.filter((value) => value === index).length);
const shuffled = [0, 1, 2, 3].map((index) => topics.flatMap((topic) => topic.test).filter((question) => question.correct === index).length);
if (topics.length === 0) problems.push("no topics");
if (topics.some((topic) => !topic.essence)) problems.push(`${topics.filter((topic) => !topic.essence).length} topics left empty`);

const summary = {
  file: file.split(/[\\/]/).pop(), subject, grade, language, pages, cover: facts, topics: topics.length,
  filled: topics.filter((topic) => topic.essence).length,
  withScene: topics.filter((topic) => topic.scene).length,
  steps: steps.length, failedSteps: steps.filter((step) => !step.ok).length,
  slowestStepS: Math.round(Math.max(0, ...steps.map((step) => step.ms)) / 1000),
  rightAnswerPlaceFromReader: positions, rightAnswerPlaceShown: shuffled,
  problems,
  scenes: topics.map((topic) => `§${topic.n} ${topic.title} → ${sceneCode(topic.scene) || "-"}`),
  sample: topics.slice(0, 2).map((topic) => ({ n: topic.n, title: topic.title, quarter: topic.quarter, essence: topic.essence, homework: topic.homework, scene: topic.scene, test: topic.test })),
};
if (reportFile) writeFileSync(reportFile, JSON.stringify({ ...summary, steps, allTopics: topics }, null, 2));
console.log(JSON.stringify(summary, null, 2));
console.log(problems.length ? `RESULT: FAIL (${problems.length} problems)` : "RESULT: PASS");
process.exit(problems.length ? 1 : 0);
