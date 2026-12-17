import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { QUARTER_WEEKS, countPdfPages, fillTopic, parseJson, placeByQuarters, quarterWeeks, readOutline, sameSubject, sceneFromCode, shuffleChoices, readBookFacts, wrongBook, editTopic, applyAnswer, looksEnglish, wrongLanguage, nextBatch, noAnswer, fillTopic as fill2 } from "../src/lib/book-plan.ts";

const BOOK = "0b6f1a2c-3d4e-4f50-8a9b-1c2d3e4f5a6b";

describe("lesson plan from a book", () => {
  it("reads the contents into topics with stable keys", () => {
    const topics = readOutline(parseJson('```json\n{"topics":[{"code":"1.1","title":"Hujayra","chapter":"1-bob","page":7,"hours":2},{"title":"x"},{"code":"1.2","title":"To‘qima","page":9999,"hours":9}]}\n```'), BOOK, 120);
    assert.equal(topics.length, 2);
    assert.equal(topics[0]!.key, "sb0b6f1a2c3d-1");
    assert.equal(topics[0]!.hours, 2);
    assert.equal(topics[1]!.page, 0, "a page outside the PDF is dropped");
    assert.equal(topics[1]!.hours, 1, "odd hours fall back to 1");
  });

  it("places topics by quarters and squeezes a long book into the year", () => {
    const short = placeByQuarters(Array.from({ length: 10 }, () => ({ hours: 2, quarter: 0, week: 0 })), 2);
    assert.deepEqual(short.map((item) => item.quarter), [1, 1, 1, 1, 1, 1, 1, 1, 2, 2]);
    const long = placeByQuarters(Array.from({ length: 200 }, () => ({ hours: 1, quarter: 0, week: 0 })), 2);
    assert.equal(long[0]!.quarter, 1);
    assert.equal(long[199]!.quarter, 4);
    assert.ok(long.every((item) => item.week >= 1 && item.week <= 34));
  });

  it("keeps only scenes we can draw", () => {
    assert.deepEqual(sceneFromCode("cell:plant"), { kind: "own", scene: "cell", mode: "plant" });
    assert.deepEqual(sceneFromCode("solid:cube"), { kind: "solid", solid: "cube" });
    assert.deepEqual(sceneFromCode("reaction:hcl+naoh"), { kind: "reaction", a: "hcl", b: "naoh" });
    assert.deepEqual(sceneFromCode("pendulum"), { kind: "pendulum" });
    assert.equal(sceneFromCode("cell:<script>"), null);
    assert.equal(sceneFromCode(""), null);
  });

  it("fills a topic and drops broken test questions", () => {
    const [topic] = readOutline({ topics: [{ title: "Kuch", page: 3 }] }, BOOK, 10);
    const ok = fillTopic(topic!, {
      essence: "Kuch — jismga ta’sir. U nyutonda o‘lchanadi.",
      tasks: [{ q: "Kuch birligi?", a: "Nyuton" }, { q: "", a: "x" }],
      test: [
        { q: "Kuch birligi?", choices: ["Nyuton", "Joul", "Vatt", "Metr"], correct: 0 },
        { q: "Bad", choices: ["a", "a"], correct: 0 },
        { q: "Bad2", choices: ["a", "b"], correct: 5 },
      ],
      scene: "forces:arrows", sceneHint: "Strelkani torting.", homework: "12-mashq",
    });
    assert.equal(ok, true);
    assert.equal(topic!.ready, true);
    assert.equal(topic!.tasks.length, 1);
    assert.equal(topic!.test.length, 1);
    assert.deepEqual(topic!.scene, { kind: "own", scene: "forces", mode: "arrows" });
    assert.equal(fillTopic(topic!, { essence: "" }), false);
  });

  it("counts pages of a PDF", () => {
    const pdf = Buffer.from("%PDF-1.4 1 0 obj <</Type /Pages /Count 2>> 2 0 obj <</Type /Page>> 3 0 obj <</Type/Page>>", "latin1");
    assert.equal(countPdfPages(pdf), 2);
  });
});

test("quarter weeks come from the school calendar without holidays", () => {
  const year = {
    quarters: [
      { start: "2026-09-02", end: "2026-10-31" },
      { start: "2026-11-09", end: "2026-12-27" },
      { start: "2027-01-12", end: "2027-03-20" },
      { start: "2027-03-30", end: "2027-05-25" },
    ],
    holidays: [{ from: "2026-12-14", to: "2026-12-25" }],
  };
  const weeks = quarterWeeks(year);
  assert.equal(weeks.length, 4);
  // The 2nd quarter loses two weeks of holidays.
  assert.ok(weeks[1]! < quarterWeeks({ ...year, holidays: [] })[1]!);
  assert.deepEqual(quarterWeeks(null), QUARTER_WEEKS);
  // Fewer weeks in the 2nd quarter → topics move to later quarters sooner.
  const topics = Array.from({ length: 60 }, () => ({ hours: 1, quarter: 0, week: 0 }));
  const placed = placeByQuarters(topics, 2, [8, 4, 10, 8]);
  assert.equal(placed[0]!.quarter, 1);
  assert.equal(placed[16]!.quarter, 2);
  assert.equal(placed[24]!.quarter, 3);
});

test("subject names in different languages match", () => {
  assert.ok(sameSubject("Физика", "physics"));
  assert.ok(sameSubject("Fizika", "Физика"));
  assert.ok(sameSubject("Математика", "algebra"));
  assert.ok(!sameSubject("Физика", "Химия"));
  assert.ok(!sameSubject("", "Физика"));
});

test("test answers are shuffled and the right one follows", () => {
  let seed = 0.3;
  const random = () => { seed = (seed * 9301 + 0.49297) % 1; return seed; };
  const item = shuffleChoices({ q: "2+2?", choices: ["4", "3", "5", "6"], correct: 0 }, random);
  assert.equal(item.choices[item.correct], "4");
  assert.deepEqual([...item.choices].sort(), ["3", "4", "5", "6"]);
  // Over many questions the right answer is not always first.
  const places = new Set(Array.from({ length: 30 }, () => shuffleChoices({ q: "q", choices: ["a", "b", "c", "d"], correct: 0 }).correct));
  assert.ok(places.size > 1);
});

test("a PDF of another subject or grade is noticed", () => {
  const facts = (raw: unknown) => readBookFacts({ book: raw, topics: [] });
  assert.equal(wrongBook(facts({ title: "Fizika 7", subject: "physics", grade: 7 }), { subject: "Математика", grade: 7 }), true);
  assert.equal(wrongBook(facts({ title: "Algebra 7", subject: "algebra", grade: 7 }), { subject: "Математика", grade: 7 }), false);
  assert.equal(wrongBook(facts({ title: "Fizika", subject: "physics", grade: 9 }), { subject: "Физика", grade: 7 }), true);
  assert.equal(wrongBook(facts({ title: "Fizika", subject: "physics", grade: 8 }), { subject: "Физика", grade: 7 }), false);
  assert.equal(wrongBook(facts({ title: "", subject: "", grade: null }), { subject: "Физика", grade: 7 }), false);
  assert.equal(wrongBook(null, { subject: "Физика", grade: 7 }), false);
});

test("the director corrects a prepared topic", () => {
  const [topic] = readOutline({ topics: [{ title: "Kasrlar", page: 3 }] }, "11111111-2222-3333-4444-555555555555", 10);
  assert.equal(editTopic(topic!, { title: "Oddiy kasrlar", homework: "12-mashq", scene: "balance:fraction", test: [{ q: "1/2+1/2?", choices: ["1", "2"], correct: 0 }] }), null);
  assert.equal(topic!.title, "Oddiy kasrlar");
  assert.equal(topic!.homework, "12-mashq");
  assert.deepEqual(topic!.scene, { kind: "own", scene: "balance", mode: "fraction" });
  assert.equal(topic!.ready, true);
  assert.match(editTopic(topic!, { test: [{ q: "x", choices: ["1", "1"], correct: 0 }] }) ?? "", /different/);
  assert.match(editTopic(topic!, { scene: "nothing:here" }) ?? "", /3D/);
  assert.equal(editTopic(topic!, { scene: "" }), null);
  assert.equal(topic!.scene, null);
});

test("a weak answer (fewer than 5 questions or English text) is asked once more, then kept", () => {
  const [topic] = readOutline({ topics: [{ code: "1", title: "Kasrlar", page: 5 }] }, "00000000-0000-0000-0000-000000000000", 40);
  const question = (k: number) => ({ q: `Savol ${k}`, choices: ["a", "b", "c", "d"], correct: k % 4 });
  const uzbek = "Kasrlarni qo'shishda maxrajlar teng bo'lsa suratlar qo'shiladi va maxraj o'zgarmaydi.";
  assert.equal(applyAnswer(topic!, { essence: uzbek, test: [1, 2, 3, 4].map(question) }, "uz"), false);
  assert.equal(topic!.ready, false);
  assert.equal(applyAnswer(topic!, { essence: uzbek, test: [1, 2, 3, 4].map(question) }, "uz"), true);
  assert.equal(topic!.ready, true);
  assert.equal(looksEnglish("The greatest common divisor is the largest number that divides each of the numbers."), true);
  assert.equal(looksEnglish(uzbek), false);
  const [second] = readOutline({ topics: [{ code: "2", title: "Bo'luvchi", page: 6 }] }, "00000000-0000-0000-0000-000000000000", 40);
  assert.equal(applyAnswer(second!, { essence: "The greatest common divisor is the largest number that divides each of them.", test: [1, 2, 3, 4, 5, 6].map(question) }, "uz"), false);
  assert.equal(applyAnswer(second!, { essence: uzbek, test: [1, 2, 3, 4, 5, 6].map(question) }, "uz"), true);
  assert.equal(second!.test.length, 5);
});

test("text in another language than chosen is caught", () => {
  const uz = "Ikki yoki bir nechta sonning umumiy bo'luvchilarining eng kattasi eng katta umumiy bo'luvchi deb ataladi.";
  const ruLatin = "Razlozhenie na mnozhiteli - eto predstavlenie algebraicheskogo vyrazheniya v vide proizvedeniya, kotoryy mozhno proverit.";
  const ru = "Химия — это наука, изучающая состав, строение и свойства веществ и их превращения.";
  assert.equal(wrongLanguage(uz, "uz"), false);
  assert.equal(wrongLanguage(ruLatin, "uz"), true);
  assert.equal(wrongLanguage(ru, "uz"), true);
  assert.equal(wrongLanguage(ru, "ru"), false);
  assert.equal(wrongLanguage(uz, "ru"), true);
  assert.equal(wrongLanguage("Что является общим множителем для выражения 12ax - 18ay?", "ru"), false);
  assert.equal(wrongLanguage("The greatest common divisor is the largest number that divides each of the numbers.", "uz"), true);
});

test("questions about the book itself are dropped; topics without an answer go one by one, then keep the title", () => {
  const [topic] = readOutline({ topics: [{ code: "1", title: "Fizika", page: 5 }] }, "00000000-0000-0000-0000-000000000000", 40);
  fill2(topic!, { essence: "Fizika tabiat hodisalarini o'rganadigan fan hisoblanadi.", test: [
    { q: "Какой ученый является автором этого учебника физики?", choices: ["a", "b", "c", "d"], correct: 0 },
    { q: "Darslikning 12-betida nima yozilgan?", choices: ["a", "b", "c", "d"], correct: 0 },
    { q: "Fizika nimani o'rganadi?", choices: ["a", "b", "c", "d"], correct: 0 },
  ] });
  assert.equal(topic!.test.length, 1);
  const topics = readOutline({ topics: [1, 2, 3].map((n) => ({ code: `${n}`, title: `M${n}`, page: n })) }, "00000000-0000-0000-0000-000000000000", 40);
  assert.equal(nextBatch(topics, 2).length, 2);
  noAnswer(nextBatch(topics, 2)); noAnswer(nextBatch(topics, 2));
  assert.equal(nextBatch(topics, 2).length, 1);
  for (let i = 0; i < 2; i += 1) assert.equal(noAnswer(nextBatch(topics, 2)), false);
  assert.equal(noAnswer(nextBatch(topics, 2)), true);
  assert.equal(topics[0]!.ready, true);
  assert.equal(nextBatch(topics, 2)[0]!.n, topics[1]!.n);
});
