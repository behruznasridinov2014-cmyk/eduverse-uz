/** Copies a text; false when the device does not allow it, so that nobody reads «Copied» for nothing. */
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* not allowed here, for example inside Telegram: the old way below */ }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(area);
  area.select();
  try { return document.execCommand('copy'); } catch { return false; } finally { area.remove(); }
}
