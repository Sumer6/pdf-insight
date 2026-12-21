import { expect, test } from "vitest";
import { completeDates, markDatesInText } from "./dates.ts";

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

test("checks dates against the PDF text in common written forms", () => {
  const texts = [
    "umowy nr 9/2024 z dnia 3\nczerwca 2024 r. Go-live 12.10.2026, start 2026-04-01",
    "Effective 1.04.2027. Issued on 5 May 2026; valid until June 30, 2026. Termin: 2 września 2026 r.",
  ];
  const found = [
    "2024-06-03",
    "2026-10-12",
    "2026-04-01",
    "2027-04-01",
    "2026-05-05",
    "2026-06-30",
    "2026-09-02",
  ];
  // A wrong year and a day the model picked for "I kwartał 2027".
  const missing = ["2026-06-03", "2027-01-01"];
  const marked = markDatesInText(
    [...found, ...missing].map((date) => ({ date, context: "Opis" })),
    texts,
  );
  expect(marked.filter((d) => d.verifiedInText).map((d) => d.date)).toEqual(
    found,
  );
  expect(
    marked.filter((d) => d.verifiedInText === false).map((d) => d.date),
  ).toEqual(missing);
});

test("marks every date of a fully scanned PDF, like its amounts", () => {
  const dates = [{ date: "2026-01-01", context: "Opis" }];
  expect(markDatesInText(dates, ["", ""])).toEqual([
    { ...dates[0], verifiedInText: false },
  ]);
});

test("leaves dates unmarked when the text could not be read", () => {
  const dates = [{ date: "2026-01-01", context: "Opis" }];
  expect(markDatesInText(dates, [])).toEqual(dates);
});

test("checks a long run of letters in linear time", () => {
  const start = performance.now();
  markDatesInText(
    [{ date: "2026-01-01", context: "Opis" }],
    ["ą".repeat(20_000) + " a".repeat(20_000)],
  );
  expect(performance.now() - start).toBeLessThan(500);
});

test("finds a date with r. or a word stuck to it", () => {
  const marked = markDatesInText(
    ["2026-03-12", "2024-06-03", "2026-04-01", "2026-05-02"].map((date) => ({
      date,
      context: "Opis",
    })),
    [
      "z dnia 12.03.2026r., umowa z 3 czerwca 2024r., start 2026-04-01r., dnia2.05.2026",
    ],
  );
  expect(marked.every((d) => d.verifiedInText)).toBe(true);
});

test("reads a slash date both day-first and month-first", () => {
  const marked = markDatesInText(
    ["2026-06-05", "2026-05-06", "2026-06-07"].map((date) => ({
      date,
      context: "Opis",
    })),
    ["Valid until 05/06/2026."],
  );
  expect(marked.map((d) => d.verifiedInText)).toEqual([true, true, false]);
});
