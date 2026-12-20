import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { History } from "./History";
import type { HistoryEntry } from "../lib/history";

const entry: HistoryEntry = {
  id: "1",
  savedAt: "2026-12-21T00:10:00.000Z",
  result: {
    document: {
      fileName: "umowa.pdf",
      pages: 3,
      language: "pl",
      type: "umowa",
      title: "Umowa serwisowa",
      date: null,
    },
    summary: "A. B. C.",
    keyPoints: ["A", "B", "C"],
    entities: { organizations: [], people: [] },
    amounts: [],
    dates: [],
    keywords: [],
  },
};
const noop = () => undefined;

it("lists saved analyses with storage information and delete actions", () => {
  const html = renderToStaticMarkup(
    <History entries={[entry]} onOpen={noop} onRemove={noop} onClear={noop} />,
  );
  expect(html).toContain("Historia analiz");
  expect(html).toContain("Umowa serwisowa");
  expect(html).toContain("umowa.pdf");
  expect(html).toContain("tylko w tej przeglądarce");
  expect(html).toContain("Usuń");
  expect(html).toContain("Wyczyść historię");
});

it("renders nothing without saved analyses", () => {
  expect(
    renderToStaticMarkup(
      <History entries={[]} onOpen={noop} onRemove={noop} onClear={noop} />,
    ),
  ).toBe("");
});
