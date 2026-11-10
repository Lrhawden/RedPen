/**
 * Text handling for PDFs set in two fonts. The marked papers use Carlito, which has no glyph for a
 * few science symbols (⇌ ∴ ✓ and so on). jsPDF drops a character its current font cannot draw, so
 * each line is cut into runs and the runs Carlito cannot draw are set in the DejaVu fallback. Pure.
 */

export interface FontRun { text: string; main: boolean }

/** Cuts text into runs one font can draw. `inMain` says whether the main font has the character. */
export function fontRuns(text: string, inMain: (ch: string) => boolean): FontRun[] {
  const runs: FontRun[] = [];
  for (const ch of text) {
    const main = inMain(ch);
    const last = runs.at(-1);
    if (last && last.main === main) last.text += ch;
    else runs.push({ text: ch, main });
  }
  return runs;
}

/**
 * Word-wraps text to a width, keeping the writer's own line breaks. `measure` gives the width of a
 * string in the same unit as `maxW`. A single word wider than the line is cut by character. Blank
 * lines are dropped, so empty text gives no lines.
 */
export function wrapText(text: string, maxW: number, measure: (s: string) => number): string[] {
  const lines: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let line = "";
    for (let word of para.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= maxW) { line = joined; continue; }
      if (line) lines.push(line);
      while (word.length > 1 && measure(word) > maxW) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > maxW) n--;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      line = word;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * jsPDF writes its own name and version as the file's producer and has no setting for it. This
 * swaps in the given name, padded with spaces after the closing bracket so every byte offset in
 * the file stays where it was. The bytes are returned unchanged if the entry is missing or the
 * name will not fit.
 */
export function setPdfProducer(bytes: Uint8Array, producer: string): Uint8Array {
  const start = "/Producer (";
  if (!/^[\w .-]+$/.test(producer)) return bytes;
  const at = indexOfAscii(bytes, start);
  if (at < 0) return bytes;
  let end = at + start.length;
  while (end < bytes.length && bytes[end] !== 0x29 /* ) */ && bytes[end] !== 0x0a) end++;
  if (bytes[end] !== 0x29) return bytes;
  const room = end + 1 - at;
  const entry = `${start}${producer})`;
  if (entry.length > room) return bytes;
  const out = bytes.slice();
  for (let i = 0; i < room; i++) out[at + i] = i < entry.length ? entry.charCodeAt(i) : 0x20;
  return out;
}

function indexOfAscii(bytes: Uint8Array, text: string): number {
  outer: for (let i = bytes.length - text.length; i >= 0; i--) {
    for (let j = 0; j < text.length; j++) if (bytes[i + j] !== text.charCodeAt(j)) continue outer;
    return i;
  }
  return -1;
}
