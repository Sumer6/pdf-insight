import { PDFDocument } from "pdf-lib";
import {
  analysisSchema,
  type Analysis,
  type PdfMetadata,
} from "../shared/analysis.ts";
import { analyze, type Attempt, type Generate } from "./analysis.ts";

// In a long document with text, the model tends to skip amounts printed only
// on scanned pages (e.g. a scanned amendment). Those pages get a separate,
// focused call that runs in parallel with the main analysis.
const maxScanPages = 5;

// Pages without a text layer, but only when the document also has text pages:
// in a fully scanned PDF the main call already looks only at images.
export async function findScanPages(
  pages: number,
  readPage: (page: number) => Promise<string>,
) {
  const scans: number[] = [];
  try {
    for (let n = 1; n <= pages; n++) if (!(await readPage(n))) scans.push(n);
  } catch {
    // A page that cannot be read leaves the main analysis on its own.
    return [];
  }
  return scans.length < pages && scans.length <= maxScanPages ? scans : [];
}

export async function analyzeScanPages(
  pdf: Buffer,
  metadata: PdfMetadata,
  scanPages: number[],
  request: Generate,
  signal: AbortSignal,
  attempts: Attempt[],
) {
  try {
    const source = await PDFDocument.load(pdf);
    const part = await PDFDocument.create();
    const copied = await part.copyPages(
      source,
      scanPages.map((page) => page - 1),
    );
    for (const page of copied) part.addPage(page);
    return await analyze(
      Buffer.from(await part.save()),
      { fileName: metadata.fileName, pages: scanPages.length },
      request,
      signal,
      attempts,
      // Scanned pages have no text layer to verify amounts against.
      async () => "",
      [],
      1,
    );
  } catch {
    // The main result stays valid without this supplement.
    return undefined;
  }
}

export function mergeScanResult(
  main: Analysis,
  scan: Analysis,
  scanPages: number[],
): Analysis {
  const physical = (page?: number) =>
    page === undefined ? undefined : scanPages[page - 1];
  const unreadable = new Set((scan.unreadablePages ?? []).map(physical));
  const read = new Set(scanPages.filter((page) => !unreadable.has(page)));

  const key = (a: { value: number; currency: string; page?: number }) =>
    [a.value, a.currency, a.page].join();
  const known = new Set(main.amounts.map(key));
  const amounts = [
    ...main.amounts,
    ...scan.amounts
      .map((a) => ({ ...a, page: physical(a.page) }))
      .filter((a) => !known.has(key(a))),
  ];
  const knownDates = new Set(main.dates.map((d) => d.date));
  const dates = [
    ...main.dates,
    ...unique(
      scan.dates.filter((d) => !knownDates.has(d.date)),
      (d) => d.date,
    ),
  ];
  const listed = new Set(amounts.map((a) => a.currency + a.value));
  const unreadablePages = (main.unreadablePages ?? []).filter(
    (page) => !read.has(page),
  );
  const omittedAmounts = (main.omittedAmounts ?? []).filter(
    (item) => !read.has(item.page),
  );
  const unlistedAmounts = (main.unlistedAmounts ?? []).filter(
    (a) => !listed.has(a.currency + a.value),
  );
  const merged = analysisSchema.safeParse({
    ...main,
    amounts,
    dates,
    entities: {
      organizations: addNew(
        main.entities.organizations,
        scan.entities.organizations,
      ),
      people: addNew(main.entities.people, scan.entities.people),
    },
    unreadablePages: unreadablePages.length ? unreadablePages : undefined,
    omittedAmounts: omittedAmounts.length ? omittedAmounts : undefined,
    unlistedAmounts: unlistedAmounts.length ? unlistedAmounts : undefined,
  });
  // The supplement must never turn a valid main result into an error.
  return merged.success ? merged.data : main;
}

function unique<T>(items: T[], key: (item: T) => string = String) {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

// Scanned pages often repeat known parties in capitals or with an initial
// ("KWADRAT SOFTWARE S.A.", "A. Kowalczyk"): those are not new entities.
function addNew(known: string[], found: string[]) {
  const key = (name: string) =>
    name.toLocaleLowerCase("pl").replace(/\s+/gu, " ").trim();
  const names = [...known];
  for (const name of found) {
    const short = /^(\p{L})\. ?(.+)$/u.exec(key(name));
    const duplicate = names.some((other) => {
      const full = key(other);
      return (
        full === key(name) ||
        (short !== null &&
          full.startsWith(short[1]) &&
          full.endsWith(` ${short[2]}`))
      );
    });
    if (!duplicate) names.push(name);
  }
  return names;
}
