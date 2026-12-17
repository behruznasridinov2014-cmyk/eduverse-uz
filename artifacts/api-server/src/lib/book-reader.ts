/**
 * Reads a school's PDF textbook with Google Gemini (the same key the homework check uses:
 * GEMINI_API_KEY). The PDF is given to Gemini's file storage once (kept there 48 hours) and then
 * asked short questions about it: the table of contents, then a few topics at a time.
 *
 * Settings (optional): GEMINI_BOOK_MODEL (default gemini-2.5-flash), BOOK_READER_TIMEOUT_MS.
 */

const KEY = process.env.GEMINI_API_KEY ?? "";
const BASE = "https://generativelanguage.googleapis.com";
// gemini-2.5-flash-lite was closed to new keys (404, checked 17 Dec 2026): 3.5-flash-lite replaces it.
const MODELS = [...new Set([process.env.GEMINI_BOOK_MODEL || "gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"])];
/** One model may not take the whole step: when it is overloaded the next one still gets time. */
const PER_MODEL_MS = Number(process.env.BOOK_READER_MODEL_MS ?? "38000");
// A request on the hosting may run 60 s; the answer must come before that.
const TIMEOUT_MS = Number(process.env.BOOK_READER_TIMEOUT_MS ?? "52000");

export const bookReaderReady = () => process.env.AI_ENABLED !== "0" && KEY.length > 0;

/** Models whose daily allowance on this key is used up, until when (an hour; the allowance renews once a day). */
const outForToday = new Map<string, number>();
const usable = (model: string) => (outForToday.get(model) ?? 0) < Date.now();
/** Every model has used its allowance for today: asking again is pointless until it renews. */
export const dailyLimitReached = () => bookReaderReady() && MODELS.every((model) => !usable(model));

/** Gives the PDF to Gemini's file storage. Returns its address and until when it is kept. */
export async function uploadPdf(pdf: Buffer, name: string): Promise<{ uri: string; until: Date } | null> {
  if (!bookReaderReady()) return null;
  const start = await fetch(`${BASE}/upload/v1beta/files`, {
    method: "POST",
    headers: {
      "x-goog-api-key": KEY,
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(pdf.length),
      "X-Goog-Upload-Header-Content-Type": "application/pdf",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: name.slice(0, 120) || "book.pdf" } }),
    signal: AbortSignal.timeout(30000),
  });
  const uploadUrl = start.headers.get("x-goog-upload-url");
  if (!start.ok || !uploadUrl) return null;
  const sent = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Length": String(pdf.length), "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
    body: new Uint8Array(pdf),
    signal: AbortSignal.timeout(45000),
  });
  if (!sent.ok) return null;
  const payload = (await sent.json().catch(() => null)) as { file?: { uri?: string; name?: string; state?: string } } | null;
  const uri = payload?.file?.uri;
  if (!uri) return null;
  // A big PDF may still be "PROCESSING" for a few seconds.
  if (payload?.file?.state === "PROCESSING" && payload.file.name) {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const check = await fetch(`${BASE}/v1beta/${payload.file.name}`, { headers: { "x-goog-api-key": KEY }, signal: AbortSignal.timeout(10000) }).catch(() => null);
      const state = check?.ok ? ((await check.json()) as { state?: string }).state : undefined;
      if (state === "ACTIVE") break;
      if (state === "FAILED") return null;
    }
  }
  return { uri, until: new Date(Date.now() + 46 * 3600 * 1000) };
}

/** Asks one question about the stored PDF; the answer is JSON text, or null when every model failed. */
export async function askAboutPdf(fileUri: string, prompt: string, maxTokens = 16000): Promise<{ text: string | null; expired: boolean }> {
  if (!bookReaderReady()) return { text: null, expired: false };
  const deadline = Date.now() + TIMEOUT_MS;
  // Google answers 503 "high demand" often: the main model, then the others, then the main one again.
  const order = [...MODELS, MODELS[0]!];
  for (const [index, model] of order.entries()) {
    if (!usable(model)) continue;
    const left = deadline - Date.now();
    if (left < 5000) break;
    // The last try may use all the time left; earlier ones keep room for the next model.
    const budget = index === order.length - 1 ? left : Math.min(left, PER_MODEL_MS);
    try {
      const response = await fetch(`${BASE}/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "x-goog-api-key": KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ file_data: { mime_type: "application/pdf", file_uri: fileUri } }, { text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: maxTokens,
            responseMimeType: "application/json",
            // Thinking makes each step much slower; the answer here is mostly reading.
            ...(model.startsWith("gemini-2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : model.startsWith("gemini-3") ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
          },
        }),
        signal: AbortSignal.timeout(budget),
      });
      if (response.status === 403 || response.status === 404) {
        const body = await response.text();
        // The stored copy was removed (after 48 hours): the caller gives the PDF again.
        if (/\bfile\b/i.test(body) && /not exist|permission/i.test(body)) return { text: null, expired: true };
        continue;
      }
      if (response.status === 429) {
        // "Per day" allowance used up: this model is skipped for a while; per-minute limits pass soon.
        const body = await response.text();
        if (/PerDay/i.test(body)) { outForToday.set(model, Date.now() + 60 * 60 * 1000); continue; }
      }
      if (!response.ok) {
        // Overloaded or rate-limited: a short pause before the next model.
        if ((response.status === 503 || response.status === 429) && deadline - Date.now() > 8000) await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }
      const payload = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
      if (text.trim()) return { text, expired: false };
    } catch {
      // timeout or network: try the next model while time is left
    }
  }
  return { text: null, expired: false };
}
