/*
 * Reads a school list straight from a file, in the browser: the names never
 * leave the computer until the owner presses «Create accounts».
 *   .xlsx  (Excel)  → one line per row, cells separated by tabs
 *   .docx  (Word)   → paragraphs as lines, table rows as tab-separated lines
 *   .csv / .txt     → as is
 * .xlsx and .docx are zip files; they are unpacked with the browser's own
 * DecompressionStream, so no extra library is loaded.
 */

type ZipEntry = { name: string; method: number; size: number; offset: number };

function readZipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('not-a-zip');
  const count = view.getUint16(end + 10, true);
  let pointer = view.getUint32(end + 16, true);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(pointer, true) !== 0x02014b50) break;
    const method = view.getUint16(pointer + 10, true);
    const size = view.getUint32(pointer + 20, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    const offset = view.getUint32(pointer + 42, true);
    const name = decoder.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength));
    entries.push({ name, method, size, offset });
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function unzipText(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nameLength = view.getUint16(entry.offset + 26, true);
  const extraLength = view.getUint16(entry.offset + 28, true);
  const start = entry.offset + 30 + nameLength + extraLength;
  const data = bytes.slice(start, start + entry.size);
  if (entry.method === 0) return new TextDecoder().decode(data);
  if (entry.method !== 8 || typeof DecompressionStream === 'undefined') throw new Error('unsupported');
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Response(stream).text();
}

const xml = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
const byTag = (node: Element | Document, tag: string) => Array.from(node.getElementsByTagName(tag));
const columnIndex = (ref: string) => {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return Math.max(0, index - 1);
};

async function xlsxLines(bytes: Uint8Array, entries: ZipEntry[]): Promise<string[]> {
  const shared: string[] = [];
  const sharedEntry = entries.find((entry) => entry.name === 'xl/sharedStrings.xml');
  if (sharedEntry) {
    for (const item of byTag(xml(await unzipText(bytes, sharedEntry)), 'si')) shared.push(byTag(item, 't').map((node) => node.textContent ?? '').join(''));
  }
  const sheets = entries
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/.test(entry.name))
    .sort((a, b) => Number(a.name.match(/\d+/)?.[0]) - Number(b.name.match(/\d+/)?.[0]));
  const lines: string[] = [];
  for (const sheet of sheets) {
    for (const row of byTag(xml(await unzipText(bytes, sheet)), 'row')) {
      const cells: string[] = [];
      for (const cell of byTag(row, 'c')) {
        const type = cell.getAttribute('t');
        const value = byTag(cell, 'v')[0]?.textContent ?? '';
        const text = type === 's' ? shared[Number(value)] ?? '' : type === 'inlineStr' ? byTag(cell, 't').map((node) => node.textContent ?? '').join('') : value;
        cells[columnIndex(cell.getAttribute('r') ?? '')] = text.trim();
      }
      const line = Array.from(cells, (cell) => cell ?? '').join('\t').replace(/\t+$/, '');
      if (line.trim()) lines.push(line);
    }
    lines.push('');
  }
  return lines;
}

async function docxLines(bytes: Uint8Array, entries: ZipEntry[]): Promise<string[]> {
  const entry = entries.find((item) => item.name === 'word/document.xml');
  if (!entry) return [];
  const doc = xml(await unzipText(bytes, entry));
  const body = byTag(doc, 'w:body')[0];
  if (!body) return [];
  const textOf = (node: Element) => byTag(node, 'w:t').map((item) => item.textContent ?? '').join('').trim();
  const lines: string[] = [];
  for (const child of Array.from(body.children)) {
    if (child.tagName === 'w:p') lines.push(textOf(child));
    else if (child.tagName === 'w:tbl') {
      for (const row of byTag(child, 'w:tr')) lines.push(byTag(row, 'w:tc').map(textOf).join('\t'));
    }
  }
  return lines;
}

/** The text of a list file, ready for the same reader as a pasted list. */
export async function readListFile(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || name.endsWith('.docx')) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const entries = readZipEntries(bytes);
    const lines = name.endsWith('.xlsx') ? await xlsxLines(bytes, entries) : await docxLines(bytes, entries);
    return lines.join('\n');
  }
  if (name.endsWith('.xls') || name.endsWith('.doc')) throw new Error('old-format');
  const buffer = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  // Old Excel exports in Windows-1251 show up as «�»: read them again in that code page.
  return utf8.includes('�') ? new TextDecoder('windows-1251').decode(buffer) : utf8;
}
