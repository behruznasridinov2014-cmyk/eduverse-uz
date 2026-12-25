import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forecast, plannedBsb, quarterAt, quarterResult, quarterSpan, quartersOf, retakeCap, schoolYearOf, toFive, yearResult } from "../src/lib/report-card.ts";

describe("100-point report card", () => {
  it("turns points into the five-point mark at the official borders", () => {
    assert.deepEqual([100, 86, 85, 66, 65, 30, 29, 0].map(toFive), [5, 5, 4, 4, 3, 3, 2, 2]);
  });
  it("asks for 1, 2 or 3 chapter works by the lessons a week", () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(plannedBsb), [1, 1, 2, 2, 3, 3]);
  });
  it("adds 10 + 50 + 40", () => {
    const result = quarterResult([8, 9, 10, 9], [{ kind: "bsb", max: 25, points: 20 }, { kind: "bsb", max: 25, points: 25 }, { kind: "chsb", max: 40, points: 34 }]);
    assert.deepEqual(result, { formative: 9, marks: 4, bsb: 45, chsb: 34, total: 88, five: 5, sofar: null });
  });
  it("scales works with other maximums and never goes over 100", () => {
    assert.equal(quarterResult([10], [{ kind: "bsb", max: 20, points: 20 }, { kind: "chsb", max: 30, points: 30 }]).total, 100);
    assert.equal(quarterResult([10], [{ kind: "bsb", max: 20, points: 10 }, { kind: "chsb", max: 30, points: 15 }]).total, 55);
  });
  it("gives no quarter mark while a work is missing", () => {
    const missed = quarterResult([8], [{ kind: "bsb", max: 25, points: 20 }, { kind: "bsb", max: 25, points: null }, { kind: "chsb", max: 40, points: 40 }]);
    assert.equal(missed.total, null); assert.equal(missed.five, null);
    const early = quarterResult([8], [{ kind: "bsb", max: 25, points: 20 }]);
    assert.equal(early.total, null); assert.equal(early.sofar, 80);
    assert.deepEqual(quarterResult([], []), { formative: null, marks: 0, bsb: null, chsb: null, total: null, five: null, sofar: null });
  });
  it("says what the last work must bring, and checks out when it does", () => {
    const works = [{ kind: "bsb" as const, max: 50, points: 40 }];
    const plan = forecast([8, 8], works)!;
    assert.equal(plan.max, 40);
    for (const { five, points } of plan.need) if (points !== null) {
      assert.ok(quarterResult([8, 8], [...works, { kind: "chsb", max: 40, points }]).five! >= five);
      if (points > 0) assert.ok(quarterResult([8, 8], [...works, { kind: "chsb", max: 40, points: points - 1 }]).five! < five);
    }
    assert.equal(forecast([5], [{ kind: "bsb", max: 50, points: 10 }])!.need[0]!.points, null);
    assert.equal(forecast([], works), null);
    assert.equal(forecast([8], []), null);
  });
  it("caps a retake without a good reason at 65 %", () => { assert.equal(retakeCap(40), 26); assert.equal(retakeCap(25), 16); });
  it("averages the finished quarters for the year", () => {
    assert.deepEqual(yearResult([90, null, 80, null]), { total: 85, five: 4, quarters: 2 });
    assert.equal(yearResult([null, null]), null);
  });
  it("finds the quarter and leaves no day out", () => {
    assert.equal(schoolYearOf("2026-12-25"), 2026); assert.equal(schoolYearOf("2027-05-01"), 2026);
    const quarters = quartersOf(2026, null);
    assert.equal(quarterAt(quarters, "2026-12-25"), 2); assert.equal(quarterAt(quarters, "2026-11-03"), 1); assert.equal(quarterAt(quarters, "2027-06-10"), 4);
    assert.deepEqual(quarterSpan(quarters, 2, 2026), { from: "2026-11-09", to: "2027-01-11" });
    assert.deepEqual(quarterSpan(quarters, 4, 2026), { from: "2027-03-30", to: "2027-07-31" });
    const old = [{ start: "2025-09-02", end: "2025-10-30" }, { start: "2025-11-09", end: "2025-12-27" }, { start: "2026-01-12", end: "2026-03-20" }, { start: "2026-03-30", end: "2026-05-25" }];
    assert.equal(quartersOf(2026, old)[0]!.start, "2026-09-02");
  });
});
