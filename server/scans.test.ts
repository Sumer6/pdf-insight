import { expect, test } from "vitest";
import { analysisSchema, type Analysis } from "../shared/analysis.ts";
import { findScanPages, mergeScanResult, readAllPages } from "./scans.ts";

const base: Analysis = {
  document: {
    fileName: "umowa.pdf",
    pages: 12,
    language: "pl",
    type: "umowa",
    title: "Umowa",
    date: "2026-03-12",
  },
  summary: "Umowa ustala abonament. Aneks zmienia stawkę. Strony podpisały.",
  keyPoints: ["Abonament", "Aneks", "Podpisy"],
  entities: { organizations: ["Alfa S.A."], people: [] },
  amounts: [
    {
      value: 12300,
      currency: "PLN",
      context: "Abonament",
      page: 4,
      verifiedInText: true,
    },
  ],
  dates: [{ date: "2026-03-20", context: "Aneks" }],
  keywords: [],
  unreadablePages: [11],
  omittedAmounts: [
    { page: 4, count: 1 },
    { page: 11, count: 2 },
  ],
  unlistedAmounts: [{ value: 13100, currency: "PLN" }],
};

test("finds pages without a text layer only in mixed documents", () => {
  expect(findScanPages(["Strona", "", "Tekst", ""])).toEqual([2, 4]);
  expect(findScanPages(["", ""])).toEqual([]);
  expect(findScanPages(["tekst", "tekst"])).toEqual([]);
  expect(findScanPages([])).toEqual([]);
});

test("adds amounts and dates read from scanned pages with physical page numbers", () => {
  const scan: Analysis = {
    ...base,
    document: { ...base.document, pages: 1 },
    amounts: [
      {
        value: 13100,
        currency: "PLN",
        context: "Nowa stawka od 2027-04-01",
        page: 1,
        verifiedInText: false,
      },
    ],
    dates: [
      { date: "2026-03-20", context: "Data aneksu" },
      { date: "2027-04-01", context: "Nowa stawka" },
    ],
    unreadablePages: undefined,
    omittedAmounts: undefined,
    unlistedAmounts: undefined,
  };
  const merged = mergeScanResult(base, scan, [11]);
  expect(analysisSchema.parse(merged)).toBeTruthy();
  expect(
    merged.amounts.map((a) => [a.value, a.page, a.verifiedInText]),
  ).toEqual([
    [12300, 4, true],
    [13100, 11, false],
  ]);
  expect(merged.dates.map((d) => d.date)).toEqual(["2026-03-20", "2027-04-01"]);
  expect(merged.unreadablePages).toBeUndefined();
  expect(merged.omittedAmounts).toEqual([{ page: 4, count: 1 }]);
  expect(merged.unlistedAmounts).toBeUndefined();
  expect(merged.summary).toBe(base.summary);
});

test("keeps the warning when the scanned page could not be read either", () => {
  const scan: Analysis = {
    ...base,
    document: { ...base.document, pages: 1 },
    amounts: [],
    dates: [],
    unreadablePages: [1],
    omittedAmounts: undefined,
    unlistedAmounts: undefined,
  };
  const merged = mergeScanResult(base, scan, [11]);
  expect(merged.unreadablePages).toEqual([11]);
  expect(merged.unlistedAmounts).toEqual([{ value: 13100, currency: "PLN" }]);
});

test("keeps the main result when the merged result would be invalid", () => {
  const scan: Analysis = {
    ...base,
    document: { ...base.document, pages: 1 },
    amounts: [
      {
        value: 13100,
        currency: "PLN",
        context: "Nowa stawka",
        page: 1,
        verifiedInText: false,
      },
    ],
    unreadablePages: undefined,
    omittedAmounts: undefined,
    unlistedAmounts: undefined,
  };
  expect(mergeScanResult(base, scan, [99])).toBe(base);
});

test("reads every page once in order, or nothing when a page cannot be read", async () => {
  const text = ["Strona", "", "Tekst"];
  expect(await readAllPages(3, async (page) => text[page - 1])).toEqual(text);
  const broken = async (page: number) => {
    if (page === 2) throw new Error("broken page");
    return "";
  };
  // No texts: no scan supplement and no date marks.
  expect(await readAllPages(3, broken)).toEqual([]);
});

test("takes only amounts and dates from scanned pages, not parties", () => {
  const main: Analysis = {
    ...base,
    entities: {
      organizations: ["Kwadrat Software S.A."],
      people: ["Anna Kowalczyk", "Paweł Dąbrowski"],
    },
  };
  const scan: Analysis = {
    ...base,
    document: { ...base.document, pages: 1 },
    amounts: [],
    dates: [],
    entities: {
      organizations: ["KWADRAT SOFTWARE S.A. Wrocław", "Nowa Firma sp. z o.o."],
      people: ["A. Kowalczyk", "P. Dąbrowski", "Jan Nowak", "J. Kowalczyk"],
    },
    unreadablePages: undefined,
    omittedAmounts: undefined,
    unlistedAmounts: undefined,
  };
  expect(mergeScanResult(main, scan, [11]).entities).toEqual(main.entities);
});

test("keeps dates in chronological order after adding scanned pages", () => {
  const scan: Analysis = {
    ...base,
    document: { ...base.document, pages: 1 },
    amounts: [],
    dates: [{ date: "2026-03-12", context: "Umowa" }],
    unreadablePages: undefined,
    omittedAmounts: undefined,
    unlistedAmounts: undefined,
  };
  expect(mergeScanResult(base, scan, [11]).dates.map((d) => d.date)).toEqual([
    "2026-03-12",
    "2026-03-20",
  ]);
});

test("adds a date read only from a scanned page as the scan describes it", () => {
  const scan: Analysis = {
    ...base,
    document: { ...base.document, pages: 1 },
    amounts: [],
    dates: [
      { date: "2026-03-20", context: "Data aneksu" },
      { date: "2027-03-20", context: "Data zawarcia aneksu" },
    ],
    unreadablePages: undefined,
    omittedAmounts: undefined,
    unlistedAmounts: undefined,
  };
  expect(mergeScanResult(base, scan, [11]).dates).toEqual([
    { date: "2026-03-20", context: "Aneks" },
    { date: "2027-03-20", context: "Data zawarcia aneksu" },
  ]);
});
