import { it, expect } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readPdf, validateFile, maxBytes } from "./pdf.ts";

it("accepts exactly 10 MB with missing browser MIME", () => {
  expect(() =>
    validateFile(new File([new Uint8Array(maxBytes)], "a.PDF")),
  ).not.toThrow();
});
it.each([
  new File([], "empty.pdf"),
  new File(["text"], "a.txt"),
  new File(["text"], "a.pdf", { type: "text/plain" }),
  new File([new Uint8Array(maxBytes + 1)], "a.pdf"),
])("rejects invalid file metadata %#", (file) =>
  expect(() => validateFile(file)).toThrow(),
);
it("checks signature before parsing", async () => {
  await expect(
    readPdf(new File(["wrong"], "a.pdf"), getDocument),
  ).rejects.toThrow("nagłówka");
});
it("handles corrupt PDFs", async () => {
  await expect(
    readPdf(new File(["%PDF-1.7\ninvalid"], "a.pdf"), getDocument),
  ).rejects.toThrow("uszkodzony");
});

it("recognizes only empty pages and closes the OCR worker", async () => {
  const { vi } = await import("vitest");
  const recognize = vi.fn().mockResolvedValue("  Scan  ");
  const close = vi.fn(async () => undefined);
  const page = (str: string) => ({
    getTextContent: async () => ({ items: [{ str }] }),
    cleanup: vi.fn(),
  });
  const load = vi.fn(() => ({
    promise: Promise.resolve({
      numPages: 2,
      getPage: async (n: number) => page(n === 1 ? "text" : ""),
    }),
    destroy: vi.fn(),
  }));
  const file = new File(["%PDF-1.7"], "sample.pdf");
  const result = await readPdf(
    file,
    load as unknown as typeof getDocument,
    async () => ({ recognize, close }),
  );
  expect(result.scans).toEqual([{ page: 2, text: "Scan" }]);
  expect(recognize).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledOnce();
  const fallback = await readPdf(
    file,
    load as unknown as typeof getDocument,
    async () => {
      throw new Error("offline");
    },
  );
  expect(fallback.scans).toEqual([]);
  expect(fallback.emptyPages).toEqual([2]);
});

it("continues if OCR initialization never resolves", async () => {
  const { vi } = await import("vitest");
  const page = {
    getTextContent: async () => ({ items: [] }),
    cleanup: vi.fn(),
  };
  const load = () => ({
    promise: Promise.resolve({ numPages: 1, getPage: async () => page }),
    destroy: vi.fn(),
  });
  const file = new File(["%PDF-1.7"], "sample.pdf");
  vi.useFakeTimers();
  try {
    const result = readPdf(
      file,
      load as unknown as typeof getDocument,
      () => new Promise(() => {}),
    );
    await vi.advanceTimersByTimeAsync(9000);
    await expect(result).resolves.toMatchObject({ scans: [] });
  } finally {
    vi.useRealTimers();
  }
}, 1200);
