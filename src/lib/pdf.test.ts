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

it("reports pages without a text layer without running OCR", async () => {
  const { vi } = await import("vitest");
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
  const result = await readPdf(
    new File(["%PDF-1.7"], "sample.pdf"),
    load as unknown as typeof getDocument,
  );
  expect(result.emptyPages).toEqual([2]);
  expect(result.texts).toEqual(["text", ""]);
  expect(result).not.toHaveProperty("scans");
});
