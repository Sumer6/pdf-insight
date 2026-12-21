import type { Analysis } from "../shared/analysis.ts";

type DateItem = Analysis["dates"][number];

// Dates written as 2026-10-12 or 12.10.2026; impossible dates are skipped.
function datesIn(text: string) {
  const found: string[] = [];
  const pattern = /\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{2})\.(\d{2})\.(\d{4})\b/gu;
  for (const m of text.matchAll(pattern)) {
    const iso = m[1] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[6]}-${m[5]}-${m[4]}`;
    const parsed = new Date(`${iso}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso))
      found.push(iso);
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
    for (const date of datesIn(text))
      if (!byDate.has(date)) byDate.set(date, [text]);
  return [...byDate].map(([date, contexts]) => ({
    date,
    context: contexts.join("; "),
  }));
}

export function sentences(text: string, language: string) {
  const segmenter = new Intl.Segmenter(language, { granularity: "sentence" });
  return [...segmenter.segment(text)].map((s) => s.segment.trim());
}
