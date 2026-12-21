import type { Analysis } from "../shared/analysis.ts";

type DateItem = Analysis["dates"][number];

// Dates written as 2026-10-12 or 12.10.2026; impossible dates are skipped.
function datesIn(text: string) {
  const found: { iso: string; written: string }[] = [];
  const patterns = [
    /\b(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})\b/gu,
    /\b(?<day>\d{2})\.(?<month>\d{2})\.(?<year>\d{4})\b/gu,
  ];
  for (const pattern of patterns)
    for (const m of text.matchAll(pattern)) {
      const { year, month, day } = m.groups ?? {};
      const iso = `${year}-${month}-${day}`;
      const parsed = new Date(`${iso}T00:00:00Z`);
      if (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().startsWith(iso)
      )
        found.push({ iso, written: m[0] });
    }
  return found;
}

// One entry per date with its descriptions joined. A date the model wrote in
// the summary or key points but left out of the list is added with the
// sentence that mentions it.
export function completeDates(dates: DateItem[], texts: string[]) {
  const byDate = new Map<string, string[]>();
  for (const { date, context } of dates) {
    const contexts = byDate.get(date) ?? [];
    if (!contexts.includes(context)) contexts.push(context);
    byDate.set(date, contexts);
  }
  for (const text of texts)
    for (const { iso, written } of datesIn(text))
      if (!byDate.has(iso)) byDate.set(iso, [clauseWith(text, written)]);
  return [...byDate]
    .map(([date, contexts]) => ({ date, context: contexts.join("; ") }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// The clause that mentions the date ("12 300,00" keeps its comma), cut to
// about 100 characters at a word boundary.
function clauseWith(text: string, written: string) {
  const clause =
    text.split(/[;,]\s/u).find((part) => part.includes(written)) ?? text;
  if (clause.length <= 100) return clause;
  // About 100 characters around the date, cut at spaces where possible.
  const at = clause.indexOf(written);
  const after = at + written.length;
  const space = clause.indexOf(" ", Math.max(0, at - 50));
  const start = at > 50 && space >= 0 && space < at ? space + 1 : 0;
  const limit = Math.max(start + 100, after);
  const cut = clause.lastIndexOf(" ", limit);
  const end =
    limit >= clause.length ? clause.length : cut >= after ? cut : limit;
  const prefix = start > 0 ? "…" : "";
  const suffix = end < clause.length ? "…" : "";
  return `${prefix}${clause.slice(start, end)}${suffix}`;
}
