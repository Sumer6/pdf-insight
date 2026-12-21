import { expect, test, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { analysisSchema, type Analysis } from "../shared/analysis.ts";
import { analyzeLong, mergeAnalyses, splitPdf } from "./chunking.ts";
import type { Attempt } from "./analysis.ts";

async function blankPdf(pages: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage();
  return Buffer.from(await doc.save());
}

function part(fileName: string, pages: number, extra: Partial<Analysis> = {}) {
  return {
    document: {
      fileName,
      pages,
      language: "pl",
      type: "raport" as const,
      title: "Raport roczny",
      date: "2026-01-31",
    },
    summary: "Część opisuje wyniki. Sprzedaż wzrosła. Koszty spadły.",
    keyPoints: ["Wyniki", "Sprzedaż", "Koszty"],
    entities: { organizations: ["Alfa S.A."], people: [] },
    amounts: [],
    dates: [],
    keywords: ["sprzedaż"],
    ...extra,
  };
}

test("splits a PDF into page ranges", async () => {
  const chunks = await splitPdf(await blankPdf(25));
  expect(chunks.map((c) => [c.firstPage, c.pages])).toEqual([
    [1, 9],
    [10, 9],
    [19, 7],
  ]);
  const last = await PDFDocument.load(chunks[2].pdf);
  expect(last.getPageCount()).toBe(7);
});

test("merges partial results with physical page numbers and no duplicates", () => {
  const merged = mergeAnalyses(
    [
      {
        firstPage: 1,
        result: part("a.pdf", 10, {
          amounts: [{ value: 100, currency: "PLN", context: "Cena", page: 3 }],
          dates: [{ date: "2026-01-31", context: "Data raportu" }],
          unreadablePages: [2],
        }),
      },
      {
        firstPage: 11,
        result: part("a.pdf", 5, {
          amounts: [{ value: 50, currency: "EUR", context: "Opłata", page: 2 }],
          dates: [{ date: "2026-01-31", context: "Data raportu" }],
          entities: { organizations: ["Alfa S.A.", "Beta"], people: ["Jan"] },
          keywords: ["sprzedaż", "koszty"],
          omittedAmounts: [{ page: 4, count: 1 }],
        }),
      },
    ],
    { fileName: "raport.pdf", pages: 15 },
    {
      summary: "Raport opisuje rok. Sprzedaż wzrosła. Koszty spadły.",
      keyPoints: ["Rok", "Sprzedaż", "Koszty"],
    },
  );
  expect(analysisSchema.parse(merged)).toBeTruthy();
  expect(merged.document).toMatchObject({ fileName: "raport.pdf", pages: 15 });
  expect(merged.amounts.map((a) => a.page)).toEqual([3, 12]);
  expect(merged.dates).toHaveLength(1);
  expect(merged.entities).toEqual({
    organizations: ["Alfa S.A.", "Beta"],
    people: ["Jan"],
  });
  expect(merged.keywords).toEqual(["sprzedaż", "koszty"]);
  expect(merged.unreadablePages).toEqual([2]);
  expect(merged.omittedAmounts).toEqual([{ page: 14, count: 1 }]);
  expect(merged.summary).toContain("Raport opisuje rok");
});

test("analyzes every chunk once and combines the summaries", async () => {
  const pdf = await blankPdf(25);
  const output = JSON.stringify({
    unreadablePages: [],
    result: {
      document: { language: "pl", type: "raport", title: null, date: null },
      summary: "Część opisuje wyniki. Sprzedaż wzrosła. Koszty spadły.",
      keyPoints: ["Wyniki", "Sprzedaż", "Koszty"],
      entities: { organizationCandidates: [], people: [] },
      keywords: [],
      dates: [],
      amounts: [],
    },
  });
  const request = vi.fn(async () => output);
  const synthesize = vi.fn(async () => ({
    summary: "Dokument opisuje rok. Sprzedaż wzrosła. Koszty spadły.",
    keyPoints: ["Rok", "Sprzedaż", "Koszty"],
  }));
  const attempts: Attempt[] = [];
  const result = await analyzeLong(
    pdf,
    { fileName: "dlugi.pdf", pages: 25 },
    request,
    new AbortController().signal,
    attempts,
    async () => "",
    synthesize,
  );
  expect(request).toHaveBeenCalledTimes(3);
  expect(synthesize).toHaveBeenCalledOnce();
  expect(result.document.pages).toBe(25);
  expect(result.summary).toContain("Dokument opisuje rok");
  expect(attempts.map((a) => a.outcome)).toEqual([
    "success",
    "success",
    "success",
  ]);
});

const partOutput = (summary: string) =>
  JSON.stringify({
    unreadablePages: [],
    result: {
      document: { language: "pl", type: "raport", title: null, date: null },
      summary,
      keyPoints: ["Wyniki", "Sprzedaż", "Koszty"],
      entities: { organizationCandidates: [], people: [] },
      keywords: [],
      dates: [],
      amounts: [],
    },
  });

test("splits into even parts so the last one is not a single page", async () => {
  const chunks = await splitPdf(await blankPdf(31));
  expect(chunks.map((c) => c.pages)).toEqual([8, 8, 8, 7]);
});

test("keeps the other parts when one part has too little content, without retries", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(partOutput("Część A. Ma dane. Jest pełna."))
    .mockResolvedValueOnce("not json")
    .mockResolvedValueOnce(partOutput("Część C. Ma dane. Jest pełna."));
  const result = await analyzeLong(
    await blankPdf(25),
    { fileName: "dlugi.pdf", pages: 25 },
    request,
    new AbortController().signal,
    [],
    async () => "",
    async () => ({
      summary: "Całość. Ma dane. Jest pełna.",
      keyPoints: ["A", "B", "C"],
    }),
  );
  expect(request).toHaveBeenCalledTimes(3);
  expect(result.summary).toBe("Całość. Ma dane. Jest pełna.");
});

test("falls back to the first part summary when combining fails", async () => {
  const request = vi.fn(async () =>
    partOutput("Część A. Ma dane. Jest pełna."),
  );
  const result = await analyzeLong(
    await blankPdf(25),
    { fileName: "dlugi.pdf", pages: 25 },
    request,
    new AbortController().signal,
    [],
    async () => "",
    async () => ({
      summary: "Jedno. Dwa. Trzy. Cztery. Pięć. Sześć. Siedem.",
      keyPoints: ["A", "B", "C"],
    }),
  );
  expect(result.summary).toBe("Część A. Ma dane. Jest pełna.");
});

test("keeps identical amounts listed separately on the same page", () => {
  const amount = { value: 100, currency: "PLN", context: "Pozycja", page: 2 };
  const merged = mergeAnalyses(
    [
      {
        firstPage: 1,
        result: part("a.pdf", 10, { amounts: [amount, amount] }),
      },
    ],
    { fileName: "a.pdf", pages: 31 },
    { summary: "A. B. C.", keyPoints: ["A", "B", "C"] },
  );
  expect(merged.amounts).toHaveLength(2);
});

test("analyzes the whole PDF at once when it cannot be split", async () => {
  const request = vi.fn(async () => partOutput("Całość. Ma dane. Jest pełna."));
  const synthesize = vi.fn();
  const result = await analyzeLong(
    Buffer.from("%PDF-1.7 not splittable"),
    { fileName: "zaszyfrowany.pdf", pages: 40 },
    request,
    new AbortController().signal,
    [],
    async () => "",
    synthesize,
  );
  expect(request).toHaveBeenCalledOnce();
  expect(synthesize).not.toHaveBeenCalled();
  expect(result.document.pages).toBe(40);
});

test("checks amounts in the combined summary against all listed amounts", () => {
  const amount = { value: 100, currency: "PLN", context: "Opłata", page: 2 };
  const merged = mergeAnalyses(
    [
      {
        firstPage: 1,
        result: part("a.pdf", 10, {
          amounts: [amount],
          unlistedAmounts: [{ value: 300, currency: "PLN" }],
        }),
      },
    ],
    { fileName: "a.pdf", pages: 31 },
    {
      summary:
        "Opłata wynosi 100,00 PLN. Kara to 200,00 PLN. Strony podpisały.",
      keyPoints: ["A", "B", "C"],
    },
  );
  expect(merged.unlistedAmounts).toEqual([{ value: 200, currency: "PLN" }]);
});

test("joins dates across parts and cleans the combined summary", () => {
  const merged = mergeAnalyses(
    [
      {
        firstPage: 1,
        result: part("a.pdf", 10, {
          dates: [{ date: "2026-04-01", context: "Start" }],
        }),
      },
      {
        firstPage: 11,
        result: part("a.pdf", 10, {
          dates: [{ date: "2026-04-01", context: "Ceny" }],
        }),
      },
    ],
    { fileName: "a.pdf", pages: 31 },
    {
      summary: "Umowa trwa. Koszty spadły. Strony podpisały. },",
      keyPoints: ["A", "Odbiór 2026-06-30", "C"],
    },
  );
  expect(merged.dates).toEqual([
    { date: "2026-04-01", context: "Start; Ceny" },
    { date: "2026-06-30", context: "Odbiór 2026-06-30" },
  ]);
  expect(merged.summary).toBe("Umowa trwa. Koszty spadły. Strony podpisały.");
});
