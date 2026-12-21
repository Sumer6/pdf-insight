import { z } from "zod";
import { analysisSchema, type Analysis } from "../../shared/analysis.ts";

// Analysis results (never the PDF itself) are kept only in this browser.
const key = "pdf-insight-history";
const maxEntries = 10;

const entrySchema = z.object({
  id: z.string(),
  savedAt: z.string(),
  result: analysisSchema,
});
export type HistoryEntry = z.infer<typeof entrySchema>;

// Reading localStorage throws when the browser blocks site data.
export function browserStorage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

export function loadHistory(storage?: Storage): HistoryEntry[] {
  if (!storage) return [];
  try {
    const saved: unknown = JSON.parse(storage.getItem(key) ?? "[]");
    if (!Array.isArray(saved)) return [];
    // An entry from another version of the app is skipped, not the whole list.
    return saved.flatMap((item) => {
      const entry = entrySchema.safeParse(item);
      return entry.success ? [entry.data] : [];
    });
  } catch {
    return [];
  }
}

function write(storage: Storage | undefined, entries: HistoryEntry[]) {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

export function saveToHistory(storage: Storage | undefined, result: Analysis) {
  const entry = {
    id: crypto.randomUUID(),
    savedAt: new Date().toISOString(),
    result,
  };
  return write(storage, [entry, ...loadHistory(storage)].slice(0, maxEntries));
}

export function removeFromHistory(storage: Storage | undefined, id: string) {
  write(
    storage,
    loadHistory(storage).filter((entry) => entry.id !== id),
  );
}

export function clearHistory(storage: Storage | undefined) {
  try {
    storage?.removeItem(key);
  } catch {
    // Blocked storage has nothing to clear.
  }
}
