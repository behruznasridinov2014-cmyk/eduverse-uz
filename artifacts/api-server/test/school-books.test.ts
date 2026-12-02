import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isBookPart, readBookUrl } from "../src/lib/school-books.ts";

describe("school books", () => {
  it("accepts only http(s) links", () => {
    assert.equal(readBookUrl("https://drive.google.com/file/d/abc/view"), "https://drive.google.com/file/d/abc/view");
    assert.equal(readBookUrl("  http://example.uz/book.pdf "), "http://example.uz/book.pdf");
    assert.equal(readBookUrl("javascript:alert(1)"), null);
    assert.equal(readBookUrl("not a link"), null);
    assert.equal(readBookUrl(42), null);
  });
  it("accepts a base64 part only up to the part size", () => {
    assert.equal(isBookPart("JVBERi0xLjQK", 1024), true);
    assert.equal(isBookPart("", 1024), false);
    assert.equal(isBookPart("<script>", 1024), false);
    assert.equal(isBookPart("A".repeat(2000), 1024), false);
  });
});
