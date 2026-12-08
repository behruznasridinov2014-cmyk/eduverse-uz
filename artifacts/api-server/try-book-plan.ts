/**
 * Local check of «Prepare lessons» on a real PDF, without the database:
 *   GEMINI_API_KEY=… node try-book-plan.ts ../eduverse-uz/public/books/fizika-7-darslik.pdf ru 7
 * Prints how many topics were found, their quarters, and one prepared topic. The key is only read
 * from the environment and never printed.
 */
import { readFileSync } from "node:fs";
import { countPdfPages, fillTopic, outlinePrompt, parseJson, placeByQuarters, readOutline, topicsPrompt } from "./src/lib/book-plan.ts";
import { askAboutPdf, bookReaderReady, uploadPdf } from "./src/lib/book-reader.ts";

const [file, language = "ru", grade = "7"] = process.argv.slice(2);
if (!file || !bookReaderReady()) { console.error("Usage: GEMINI_API_KEY=… node try-book-plan.ts <book.pdf> [uz|ru|en] [grade]"); process.exit(1); }
const pdf = readFileSync(file);
const book = { title: file.split(/[\\/]/).pop()!.replace(/\.pdf$/i, ""), subject: "", grade: Number(grade), language };
console.time("upload");
const stored = await uploadPdf(pdf, `${book.title}.pdf`);
console.timeEnd("upload");
if (!stored) { console.error("Upload failed"); process.exit(1); }
console.time("outline");
const outline = await askAboutPdf(stored.uri, outlinePrompt(book), 24000);
console.timeEnd("outline");
const topics = placeByQuarters(readOutline(parseJson(outline.text), "00000000-0000-0000-0000-000000000000", countPdfPages(pdf)), 2);
console.log(`pages ${countPdfPages(pdf)}, topics ${topics.length}`);
for (const topic of topics) console.log(`  Q${topic.quarter} w${topic.week} §${topic.code} ${topic.title} (p.${topic.page}, ${topic.hours}h)`);
console.time("topics");
const batch = topics.slice(0, 4);
const answer = parseJson((await askAboutPdf(stored.uri, topicsPrompt(book, batch), 30000)).text) as { topics?: Array<{ n?: number }> } | null;
console.timeEnd("topics");
for (const topic of batch) fillTopic(topic, answer?.topics?.find((item) => Number(item.n) === topic.n));
console.log(JSON.stringify(batch[0], null, 2));
console.log(`filled ${batch.filter((topic) => topic.ready).length} of ${batch.length}`);
