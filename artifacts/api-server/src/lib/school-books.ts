/** A book link is only an http(s) address (no javascript: and the like), up to 600 characters. */
export function readBookUrl(value: unknown): string | null {
  const text = typeof value === "string" ? value.trim().slice(0, 600) : "";
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** One stored part of a PDF: base64 only, not bigger than `partBytes` of the file. */
export function isBookPart(data: unknown, partBytes: number): data is string {
  return typeof data === "string" && data.length > 0 && data.length <= Math.ceil(partBytes / 3) * 4 + 8 && /^[A-Za-z0-9+/]+=*$/.test(data);
}
