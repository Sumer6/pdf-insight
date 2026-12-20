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
