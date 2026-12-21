import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FileInfo, PdfPicker } from "./PdfPicker";
import { PageNotice, Amounts } from "./Results";

it("identifies a price missing from the list without implying PDF verification", () => {
  const html = renderToStaticMarkup(
    <Amounts
      amounts={[]}
      unlistedAmounts={[{ value: 7150, currency: "EUR" }]}
    />,
  );
  expect(html).toContain("Tylko w opisie AI");
  expect(html).toContain("7\u00a0150 EUR");
  expect(html).toContain("w oryginale");
  expect(html).not.toContain("Brak danych");
  expect(html).not.toContain("Strona");
});

it("distinguishes confirmed numbers, scans and omissions without claiming the list is empty", () => {
  const html = renderToStaticMarkup(
    <Amounts
      amounts={[
        {
          page: 1,
          context: "Cena",
          currency: "EUR",
          value: 2500,
          verifiedInText: true,
        },
        {
          page: 2,
          context: "Dopłata",
          currency: "EUR",
          value: 40,
          verifiedInText: false,
        },
      ]}
      omittedAmounts={[{ page: 3, count: 2 }]}
    />,
  );
  expect(html).toContain("Do sprawdzenia");
  expect(html).toContain("Pominięte pozycje");
  expect(html).toContain("2\u00a0500");
  expect(html).toContain("Dopłata");
  const empty = renderToStaticMarkup(
    <Amounts amounts={[]} omittedAmounts={[{ page: 3, count: 1 }]} />,
  );
  expect(empty).not.toContain("Brak danych");
});

it.each([
  [1, "1 strona"],
  [2, "2 strony"],
  [12, "12 stron"],
  [22, "22 strony"],
] as const)("shows file details for %i pages", (pages, label) => {
  const html = renderToStaticMarkup(
    <FileInfo metadata={{ fileName: "test.pdf", pages }} size={1500000} />,
  );
  expect(html).toContain("test.pdf");
  expect(html).toContain(label);
  expect(html).toContain("1,5 MB");
  expect(html).not.toContain("skan");
});
it("does not warn about a readable scan", () => {
  expect(renderToStaticMarkup(<PageNotice pages={[]} />)).toBe("");
});
it("identifies one unreadable page by its number", () => {
  expect(renderToStaticMarkup(<PageNotice pages={[11]} />)).toContain(
    "na stronie 11",
  );
});

it("links to result sections and gives the export one download action", async () => {
  const { Results } = await import("./Results");
  const html = renderToStaticMarkup(
    <Results
      onReset={() => {}}
      result={{
        document: {
          fileName: "test.pdf",
          pages: 3,
          date: null,
          type: "raport",
          title: "Raport",
          language: "pl",
        },
        summary: "A. B. C.",
        keyPoints: ["A", "B", "C"],
        amounts: [],
        dates: [
          { date: "2026-03-12", context: "Zawarcie", verifiedInText: true },
          { date: "2026-06-03", context: "Inna umowa", verifiedInText: false },
        ],
        entities: { organizations: ["Acme"], people: [] },
        keywords: ["próba"],
      }}
    />,
  );
  for (const id of ["amounts", "dates", "entities", "export"]) {
    expect(html).toContain('href="#' + id + '"');
    expect(html).toContain('id="' + id + '"');
  }
  expect(html.match(/Pobierz JSON/g)).toHaveLength(1);
  expect(html).toContain("Acme");
  expect(html.match(/Nie znaleziono w tekście PDF/g)).toHaveLength(1);
  // The checks cover amounts and dates, not the meaning or completeness.
  expect(html).toContain(
    "Aplikacja sprawdza w tekście PDF tylko kwoty i daty, a nie ich znaczenie ani kompletność wyniku.",
  );
  // Shown before the summary, not below a long list of key points.
  expect(html.indexOf("Aplikacja sprawdza")).toBeLessThan(
    html.indexOf("Podsumowanie</h3>"),
  );
});

it("says the browser only checks the file before it goes to OpenAI", () => {
  const html = renderToStaticMarkup(<PdfPicker />);
  expect(html).toContain("Plik jest sprawdzany lokalnie.");
  expect(html).not.toContain("Odczyt odbywa się lokalnie");
});

it("folds amounts only when more than one would be hidden", () => {
  const amounts = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      page: 1,
      context: `Pozycja ${i + 1}`,
      currency: "PLN",
      value: 100 + i,
      verifiedInText: true,
    }));
  const seven = renderToStaticMarkup(<Amounts amounts={amounts(7)} />);
  expect(seven).not.toContain("Pozostałe kwoty");
  expect(seven).toContain("Pozycja 7");
  const eight = renderToStaticMarkup(<Amounts amounts={amounts(8)} />);
  expect(eight).toContain("Pozostałe kwoty (2)");
});
