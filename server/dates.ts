import type { Analysis } from "../shared/analysis.ts";

type DateItem = Analysis["dates"][number];

// Impossible dates such as 2026-02-30 give undefined.
function toIso(year: string, month: string | number, day: string) {
  const iso = `${year}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(iso)
    ? iso
    : undefined;
}

// Dates the model writes: 2026-10-12 or 12.10.2026.
function datesIn(text: string) {
  const found: { iso: string; written: string }[] = [];
  const patterns = [
    /\b(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})\b/gu,
    /\b(?<day>\d{2})\.(?<month>\d{2})\.(?<year>\d{4})\b/gu,
  ];
  for (const pattern of patterns)
    for (const m of text.matchAll(pattern)) {
      const { year = "", month = "", day = "" } = m.groups ?? {};
      const iso = toIso(year, month, day);
      if (iso) found.push({ iso, written: m[0] });
    }
  return found;
}

const polishMonths = [
  "stycznia",
  "lutego",
  "marca",
  "kwietnia",
  "maja",
  "czerwca",
  "lipca",
  "sierpnia",
  "września",
  "października",
  "listopada",
  "grudnia",
];
const englishMonths = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
// "czerwca", "June", "Jun" or "Sept" gives the month number.
function monthNumber(word: string) {
  const name = word.toLowerCase();
  const polish = polishMonths.indexOf(name);
  if (polish >= 0) return polish + 1;
  const english = englishMonths.findIndex(
    (month) => name.length >= 3 && month.startsWith(name),
  );
  return english >= 0 ? english + 1 : undefined;
}

// Dates as a document prints them: 2026-04-01, 1.04.2027, 05/06/2026,
// 3 czerwca 2024 r., 5 May 2026 or June 30, 2026. A slash date is read both
// day-first and month-first, since this only confirms dates. Digit lookarounds
// instead of \b also accept "12.03.2026r."; month names are 3-12 letters and
// start a word, so a long run of letters is scanned in linear time.
function documentDates(text: string) {
  const found: (string | undefined)[] = [];
  const all = (pattern: RegExp) =>
    Array.from(text.matchAll(pattern), (m) => m.groups ?? {});
  for (const { year = "", month = "", day = "" } of all(
    /(?<!\d)(?<year>\d{4})-(?<month>\d{1,2})-(?<day>\d{1,2})(?!\d)/gu,
  ))
    found.push(toIso(year, month, day));
  for (const { year = "", month = "", day = "", sep } of all(
    /(?<!\d)(?<day>\d{1,2})(?<sep>[./-])(?<month>\d{1,2})\k<sep>(?<year>\d{4})(?!\d)/gu,
  )) {
    found.push(toIso(year, month, day));
    if (sep === "/") found.push(toIso(year, day, month));
  }
  for (const { year = "", name = "", day = "" } of [
    ...all(
      /(?<!\d)(?<day>\d{1,2})(?:st|nd|rd|th)?\.?\s+(?<name>\p{L}{3,12})\.?,?\s+(?<year>\d{4})(?!\d)/gu,
    ),
    ...all(
      /(?<!\p{L})(?<name>\p{L}{3,12})\.?\s+(?<day>\d{1,2})(?:st|nd|rd|th)?,?\s+(?<year>\d{4})(?!\d)/gu,
    ),
  ]) {
    const month = monthNumber(name);
    if (month) found.push(toIso(year, month, day));
  }
  return found.filter((iso) => iso !== undefined);
}

// Like amounts, dates are checked against the PDF text. A date the text does
// not contain (a misread year, a day picked for "I kwartał 2027", a date read
// only from a scan) stays in the list, marked for checking. In a fully scanned
// PDF every date is marked, as every amount is read from the image. No texts
// at all means the pages could not be read, so nothing is marked.
export function markDatesInText(dates: DateItem[], texts: string[]) {
  if (!texts.length) return dates;
  const printed = new Set(texts.flatMap(documentDates));
  return dates.map((item) => ({
    ...item,
    verifiedInText: printed.has(item.date),
  }));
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
