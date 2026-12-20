import type { getDocument } from "pdfjs-dist";
import { metadataSchema } from "../../shared/analysis.ts";

import { maxBytes, pdfSignature } from "../../shared/upload.ts";
export { maxBytes };
export class PdfError extends Error {}

export function validateFile(file: File) {
  if (file.size > maxBytes) throw new PdfError("Plik przekracza limit 10 MB.");
  if (!file.size) throw new PdfError("Plik jest pusty.");
  if (
    !metadataSchema.shape.fileName.safeParse(file.name).success ||
    (file.type && file.type !== "application/pdf")
  )
    throw new PdfError("Wybierz dokument w formacie PDF.");
}

export async function readPdf(file: File, load: typeof getDocument) {
  validateFile(file);
  const data = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(data.subarray(0, 5)) !== pdfSignature)
    throw new PdfError("Plik nie ma prawidłowego nagłówka PDF.");
  const task = load({ data, stopAtErrors: true });
  try {
    const pdf = await task.promise;
    const metadata = metadataSchema.parse({
      fileName: file.name,
      pages: pdf.numPages,
    });
    const texts: string[] = [];
    const emptyPages: number[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join("")
        .trim();
      texts.push(text);
      if (!text) emptyPages.push(n);
      page.cleanup();
    }
    return { file, metadata, texts, emptyPages };
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException")
      throw new PdfError("PDF wymaga hasła. Wybierz odblokowaną kopię.");
    throw new PdfError(
      "Nie udało się odczytać PDF. Sprawdź, czy dokument nie jest uszkodzony.",
      { cause: error },
    );
  } finally {
    await task.destroy();
  }
}
export type PdfSelection = Awaited<ReturnType<typeof readPdf>>;
