import assert from "node:assert/strict";
import { describe, it, test } from "node:test";
import { QUARTER_WEEKS, countPdfPages, fillTopic, parseJson, placeByQuarters, quarterWeeks, readOutline, sameSubject, sceneFromCode } from "../src/lib/book-plan.ts";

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
