import { expect, test } from "vitest";
import { completeDates } from "./dates.ts";

const point =
  "Aneks z 2026-03-20 podnosi abonament miesięczny za utrzymanie z 12 300,00 PLN netto do 13 100,00 PLN netto od 2027-04-01 oraz zwiększa liczbę użytkowników z 120 do 135.";

test("keeps a date that stands after the 100th character in its description", () => {
  const [, added] = completeDates(
    [{ date: "2026-03-20", context: "Aneks" }],
    [point],
  );
  expect(added.date).toBe("2027-04-01");
  expect(added.context).toContain("od 2027-04-01");
  expect(added.context.length).toBeLessThanOrEqual(102);
});

test("keeps the whole date when the clause has no ordinary spaces", () => {
  const text = "Kara\u00a0umowna\u00a0".repeat(10) + "2026-03-20";
  const [added] = completeDates([], [text]);
  expect(added.context).toContain("2026-03-20");
});

test("lists dates in chronological order", () => {
  const dates = completeDates(
    [
      { date: "2027-01-01", context: "Koniec" },
      { date: "2026-01-01", context: "Start" },
    ],
    ["Odbiór 2026-06-30."],
  );
  expect(dates.map((d) => d.date)).toEqual([
    "2026-01-01",
    "2026-06-30",
    "2027-01-01",
  ]);
});
