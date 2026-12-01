import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { academicYearOf, classNameOf, readSubject, readTeachLanguage } from "../src/lib/class-setup.ts";

describe("class setup helpers", () => {
  it("builds the class name from grade and letter", () => {
    assert.equal(classNameOf(7, "а"), "7-А");
    assert.equal(classNameOf("10", "b"), "10-B");
    assert.equal(classNameOf(5, ""), "5");
    assert.equal(classNameOf(0, "А"), null);
    assert.equal(classNameOf(12, "А"), null);
    assert.equal(classNameOf(7, "А; drop"), null);
  });
  it("accepts only uz and ru as the language of instruction", () => {
    assert.equal(readTeachLanguage("uz"), "uz");
    assert.equal(readTeachLanguage("ru"), "ru");
    assert.equal(readTeachLanguage("en"), null);
    assert.equal(readTeachLanguage(undefined), null);
  });
  it("counts the academic year from August", () => {
    assert.equal(academicYearOf(new Date(2026, 8, 1)), "2026");
    assert.equal(academicYearOf(new Date(2027, 2, 1)), "2026");
  });
  it("reads a subject", () => {
    assert.equal(readSubject("  Физика "), "Физика");
    assert.equal(readSubject("x"), null);
    assert.equal(readSubject(5), null);
  });
});
