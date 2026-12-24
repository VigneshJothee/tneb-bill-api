/** "₹ 11,880.0" -> 11880. Returns null when there is no number in it. */
export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const m = v.replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "05 Jan 2027", "05/01/2027" (day first) or ISO -> "2027-01-05"; any other text is returned unchanged. */
export function parseDate(v: unknown): string | null {
  const s = text(v);
  if (!s) return null;
  let y = 0, m = 0, d = 0;
  let r: RegExpMatchArray | null;
  if ((r = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = s.match(/^(\d{1,2})[\s-]+([a-z]{3})[a-z]*[\s,-]+(\d{4})$/i)))
    [y, m, d] = [+r[3], MONTHS.indexOf(r[2].toLowerCase()) + 1, +r[1]];
  else if ((r = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [y, m, d] = [+r[3], +r[2], +r[1]];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (!m || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return s;
  return date.toISOString().slice(0, 10);
}

export function text(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return String(v).trim() || null;
}
