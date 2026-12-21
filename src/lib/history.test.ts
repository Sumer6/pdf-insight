import { describe, expect, it } from "vitest";
import {
  clearHistory,
  loadHistory,
  removeFromHistory,
  saveToHistory,
} from "./history.ts";
import type { Analysis } from "../../shared/analysis.ts";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

const analysis = (fileName: string): Analysis => ({
  document: {
    fileName,
    pages: 1,
    language: "pl",
    type: "inne",
    title: null,
    date: null,
  },
  summary: "Dokument opisuje test. Zawiera dane. Kończy się podpisem.",
  keyPoints: ["A", "B", "C"],
  entities: { organizations: [], people: [] },
  amounts: [],
  dates: [],
  keywords: [],
});

describe("local analysis history", () => {
  it("stores the newest analysis first and keeps at most 10", () => {
    const storage = memoryStorage();
    for (let i = 1; i <= 12; i++) saveToHistory(storage, analysis(`${i}.pdf`));
    const history = loadHistory(storage);
    expect(history).toHaveLength(10);
    expect(history[0].result.document.fileName).toBe("12.pdf");
    expect(history[9].result.document.fileName).toBe("3.pdf");
  });
  it("removes one entry and clears everything", () => {
    const storage = memoryStorage();
    saveToHistory(storage, analysis("a.pdf"));
    saveToHistory(storage, analysis("b.pdf"));
    const [newest] = loadHistory(storage);
    removeFromHistory(storage, newest.id);
    expect(loadHistory(storage).map((e) => e.result.document.fileName)).toEqual(
      ["a.pdf"],
    );
    clearHistory(storage);
    expect(loadHistory(storage)).toEqual([]);
  });
  it("ignores corrupted or tampered storage", () => {
    const storage = memoryStorage();
    storage.setItem("pdf-insight-history", "{not json");
    expect(loadHistory(storage)).toEqual([]);
    storage.setItem(
      "pdf-insight-history",
      JSON.stringify([{ id: "x", savedAt: "2026-12-21", result: { a: 1 } }]),
    );
    expect(loadHistory(storage)).toEqual([]);
  });
  it("does not fail when storage is full or blocked", () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(saveToHistory(storage, analysis("a.pdf"))).toBe(false);
  });
  it("drops only the entries that no longer pass validation", () => {
    const storage = memoryStorage();
    saveToHistory(storage, analysis("dobry.pdf"));
    const saved = JSON.parse(storage.getItem("pdf-insight-history") ?? "[]");
    // e.g. an entry written by a newer or older version of the app
    saved.push({ ...saved[0], id: "zly", result: { summary: 1 } });
    storage.setItem("pdf-insight-history", JSON.stringify(saved));
    expect(loadHistory(storage).map((e) => e.result.document.fileName)).toEqual(
      ["dobry.pdf"],
    );
  });
});

it("treats blocked storage as an empty history", async () => {
  const { browserStorage } = await import("./history.ts");
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("blocked", "SecurityError");
    },
  });
  try {
    expect(browserStorage()).toBeUndefined();
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete (globalThis as { localStorage?: Storage }).localStorage;
  }
});
