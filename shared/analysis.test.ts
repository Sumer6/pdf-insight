import { describe, expect, it } from "vitest";
import {
  analysisSchema,
  assembleAnalysis,
  modelAnalysisSchema,
} from "./analysis.ts";

const metadata = { fileName: "report.PDF", pages: 2 };
const output = {
  document: { language: "pl", type: "raport", title: null, date: null },
  summary: "Raport opisuje sprzedaż. Przychody wzrosły. Koszty spadły.",
  keyPoints: ["Sprzedaż", "Wzrost przychodów", "Spadek kosztów"],
  entities: { organizations: [], people: [] },
  amounts: [],
  dates: [],
  keywords: [],
};
const result = assembleAnalysis(output, metadata);

describe("analysis contract", () => {
  it("accepts missing facts and adds verified metadata", () => {
    expect(analysisSchema.parse(result)).toEqual({
      ...output,
      document: { ...output.document, ...metadata },
    });
    expect(modelAnalysisSchema.safeParse(result).success).toBe(false);
  });
  it("accepts seven points, five sentences, a leap day and decimal amounts", () => {
    expect(
      analysisSchema.safeParse({
        ...result,
        document: { ...result.document, language: "en", date: "2024-02-29" },
        summary:
          "Sales rose. Costs fell. Revenue grew. Profit rose. Demand increased.",
        keyPoints: [...output.keyPoints, "A", "B", "C", "D"],
        amounts: [{ value: 12.5, currency: "PLN", context: "Sales" }],
      }).success,
    ).toBe(true);
  });
  it("does not count common Polish abbreviations as sentence ends", () => {
    expect(
      analysisSchema.safeParse({
        ...result,
        summary:
          "Umowę zawarto w Warszawie, ul. Długa 5. Podpisał ją dr. Jan Kowalski. Strony to ABC Sp. z o.o. i XYZ S.A. Termin to 1 maja.",
      }).success,
    ).toBe(true);
  });
  it("counts a sentence ending with a date abbreviation as a full sentence", () => {
    expect(
      analysisSchema.safeParse({
        ...result,
        summary:
          "Umowę zawarto 12.03.2026 r. między Alfa S.A. i Beta sp. z o.o. Stawka rośnie od 01.04.2027 r. Strony podpisały aneks.",
      }).success,
    ).toBe(true);
  });
  it.each([
    "Wynagrodzenie wynosi 184 500 PLN netto. 55 350 PLN netto to zaliczka. Abonament wynosi 12 300 PLN.",
    "Umowę zawarły m.in. Alfa S.A. i Beta sp. z o.o. Abonament wynosi ok. 12 300 PLN netto. Aneks podnosi stawkę od 01.04.2027 r. Licencja obejmuje 135 użytkowników. Strony podpisały umowę.",
  ])("counts sentences around numbers and abbreviations %#", (summary) => {
    expect(analysisSchema.safeParse({ ...result, summary }).success).toBe(true);
  });
  it.each([
    { keywords: undefined },
    { summary: "Jedno zdanie." },
    { summary: "Ala. Ola. Ewa. Jan. Adam. Anna." },
    { keyPoints: ["A", "B"] },
    { keyPoints: Array(8).fill("a") },
    { keyPoints: ["a", "b", " "] },
    { amounts: [{ value: 1, currency: "ZZZ", context: "Cena" }] },
    { dates: [{ date: "2026-04-31", context: "Termin" }] },
    { extra: true },
  ])("rejects invalid fields %#", (patch) => {
    expect(analysisSchema.safeParse({ ...result, ...patch }).success).toBe(
      false,
    );
  });
  it.each([
    { date: "2025-02-29" },
    { language: "zz" },
    { language: "not_a_locale" },
    { type: "invoice" },
    { pages: 0 },
    { pages: 1.5 },
    { fileName: "../file.pdf" },
    { fileName: "file.txt" },
  ])("rejects invalid document data %#", (patch) => {
    expect(
      analysisSchema.safeParse({
        ...result,
        document: { ...result.document, ...patch },
      }).success,
    ).toBe(false);
  });
});
it("rejects amounts referring to nonexistent pages", () => {
  expect(
    analysisSchema.safeParse({
      ...result,
      amounts: [
        {
          value: 12,
          currency: "EUR",
          context: "Fee",
          page: result.document.pages + 1,
          verifiedInText: true,
        },
      ],
    }).success,
  ).toBe(false);
});
it("keeps narrative-only prices separate from sourced amounts", () => {
  const mention = { value: 718, currency: "GBP" };
  const data = { ...result, unlistedAmounts: [mention] };
  expect(analysisSchema.parse(data)).toEqual(data);
  for (const patch of [
    { currency: "ZZZ" },
    { page: 1 },
    { verifiedInText: true },
  ]) {
    expect(
      analysisSchema.safeParse({
        ...result,
        unlistedAmounts: [{ ...mention, ...patch }],
      }).success,
    ).toBe(false);
  }
});
it("accepts a warning count per page but no rejected raw amounts in JSON", () => {
  expect(
    analysisSchema.safeParse({
      ...result,
      omittedAmounts: [{ page: 2, count: 3 }],
    }).success,
  ).toBe(true);
  for (const item of [
    { page: 3, count: 1 },
    { page: 1, count: 0 },
    { page: 1, count: 1, value: 20 },
  ])
    expect(
      analysisSchema.safeParse({ ...result, omittedAmounts: [item] }).success,
    ).toBe(false);
});
