import { PDFDocument } from "pdf-lib";
import {
  analysisSchema,
  type Analysis,
  type PdfMetadata,
} from "../shared/analysis.ts";
import { analyze, type Attempt, type Generate } from "./analysis.ts";
import { extractPages, unique } from "./chunking.ts";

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
    return await analyze(
      await extractPages(
        source,
        scanPages.map((page) => page - 1),
      ),
      { fileName: metadata.fileName, pages: scanPages.length },
      request,
      signal,
      attempts,
      // Scanned pages have no text layer to verify amounts against.
      async () => "",
      // One retry: the call takes about 6 s while the main analysis takes
      // 13-15 s, so a retry rarely delays the response.
      2,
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
  // Like amounts read from an image, a date read only from a scan is marked
  // for checking: the model can misread it (e.g. the year).
  const note = ` (odczyt z obrazu ${scanPages.length === 1 ? "strony" : "stron"} ${scanPages.join(", ")}, sprawdź w oryginale)`;
  const dates = [
    ...main.dates,
    ...unique(
      scan.dates.filter((d) => !knownDates.has(d.date)),
      (d) => d.date,
    ).map((d) => ({ ...d, context: d.context + note })),
  ].sort((a, b) => a.date.localeCompare(b.date));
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
  // Parties come from the main analysis, which sees the whole PDF: scans
  // repeat them in other forms ("KWADRAT SOFTWARE S.A. Wrocław").
  const merged = analysisSchema.safeParse({
    ...main,
    amounts,
    dates,
    unreadablePages: unreadablePages.length ? unreadablePages : undefined,
    omittedAmounts: omittedAmounts.length ? omittedAmounts : undefined,
    unlistedAmounts: unlistedAmounts.length ? unlistedAmounts : undefined,
  });
  // The supplement must never turn a valid main result into an error.
  return merged.success ? merged.data : main;
}
