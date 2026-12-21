import { expect, it } from "vitest";
import { parseMoney, indexMoney } from "./money.ts";

// Test helper: is the amount in the text, optionally with this currency?
function containsAmount(text: string, value: number, currency?: string) {
  const { prices } = indexMoney(text);
  return currency
    ? (prices.get(value)?.has(currency) ?? false)
    : prices.has(value);
}

it.each([
  ["45 670,50", 45670.5],
  ["45\u00a0670,00", 45670],
  ["45,670.50", 45670.5],
  ["45.670,50", 45670.5],
  ["-99.95", -99.95],
  ["100", 100],
  ["7,5", 7.5],
  ["25,000", 25000],
  ["1.200", 1200],
  ["1,200,000", 1200000],
  ["1.500.000", 1500000],
])("parses printed amounts %s", (literal, value) =>
  expect(parseMoney(String(literal))).toBe(value),
);
it.each(["1.2345", "10 20", "1e5", "50 PLN", "30%", ""])(
  "does not guess %s",
  (value) => expect(parseMoney(value)).toBeUndefined(),
);
it("checks entire numbers, not prefixes, suffixes or percentages", () => {
  const text = "1 45 670,00 23% 10 504,10 56 174,10";
  expect(containsAmount(text, 45670)).toBe(true);
  expect(containsAmount(text, 10504.1)).toBe(true);
  for (const value of [45, 45.67, 670, 23, 4567, 56174])
    expect(containsAmount(text, value)).toBe(false);
});
it("does not confirm dates, invoice numbers or an explicitly different currency", () => {
  const text = "2026-03-12 INV/720/25 170 EUR 310 zł";
  for (const n of [2026, 720, 170])
    expect(containsAmount(text, n, "PLN")).toBe(false);
  expect(containsAmount(text, 310, "EUR")).toBe(false);
  expect(containsAmount(text, 170, "EUR")).toBe(true);
});
it("accepts groups split by a PDF line break", () => {
  expect(containsAmount("Koszt: 45\n670,50 PLN", 45670.5, "PLN")).toBe(true);
});
it("recognizes price prefixes and ignores bare measurements and identifiers", () => {
  const text = "Plan EUR 2,345.50 per month, 19 seats. Invoice 118. VAT 21 %.";
  expect(containsAmount(text, 2345.5, "PLN")).toBe(false);
  expect(containsAmount(text, 2345.5, "EUR")).toBe(true);
  for (const n of [19, 118, 21])
    expect(containsAmount(text, n, "EUR")).toBe(false);
});
it("uses the invoice currency for decimal table cells", () => {
  const text =
    "Waluta: PLN\nNetto VAT Brutto\n43 200,00 23% 9 936,00 53 136,00";
  for (const value of [43200, 9936, 53136]) {
    expect(containsAmount(text, value, "PLN")).toBe(true);
    expect(containsAmount(text, value, "USD")).toBe(false);
  }
});
it("handles common dollar and pound notation with a currency code or explicit regional prefix", () => {
  const text = "US$2,410.50 incl. shipping, £620.50 per month, CAD $90.00";
  expect(containsAmount(text, 2410.5, "USD")).toBe(true);
  expect(containsAmount(text, 620.5, "GBP")).toBe(true);
  expect(containsAmount(text, 90, "CAD")).toBe(true);
  expect(containsAmount(text, 90, "USD")).toBe(false);
});
it("does not use a nearby price to confirm a duration or rate", () => {
  const text = "150 EUR. 2.50 hours. Ratio 0.25. SLA 99.95 %.";
  for (const value of [2.5, 0.25, 99.95])
    expect(containsAmount(text, value, "EUR")).toBe(false);
});

it("distinguishes wide PDF column gaps from thousands separators", async () => {
  const { pageText } = await import("../shared/pageText.ts");
  const gap = (width: number) => ({
    str: " ",
    width,
    transform: [11, 0, 0, 11, 0, 0],
  });
  const text = pageText([
    { str: "4" },
    gap(36),
    { str: "125,50 PLN" },
    gap(32),
    { str: "2" },
    gap(3),
    { str: "400,00 PLN" },
  ]);
  expect(containsAmount(text, 125.5, "PLN")).toBe(true);
  expect(containsAmount(text, 4125.5, "PLN")).toBe(false);
  expect(containsAmount(text, 2400, "PLN")).toBe(true);
});

it("treats a dollar sign as USD", () => {
  expect(containsAmount("Total: $25,000.00 due", 25000, "USD")).toBe(true);
  expect(containsAmount("Fee $1,250 per month", 1250, "USD")).toBe(true);
});
