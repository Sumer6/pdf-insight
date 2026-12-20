import { pageText } from "../../shared/pageText.ts";
import type { getDocument } from "pdfjs-dist";
import { metadataSchema } from "../../shared/analysis.ts";

import {
  maxBytes,
  pdfSignature,
  maxOcrBytes,
  type Scan,
} from "../../shared/upload.ts";
import type { startOcr } from "./ocr";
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

export async function readPdf(
  file: File,
  load: typeof getDocument,
  openOcr?: typeof startOcr,
) {
  validateFile(file);
  const data = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(data.subarray(0, 5)) !== pdfSignature)
    throw new PdfError("Plik nie ma prawidłowego nagłówka PDF.");
  const task = load({ data, stopAtErrors: true });
  let ocr: Awaited<ReturnType<typeof startOcr>> | undefined;
  const scans: Scan[] = [];
  let remaining = maxOcrBytes - 2;
  let deadline: Promise<never> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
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
      const text = pageText(content.items);
      texts.push(text);
      if (!text) {
        emptyPages.push(n);
        if (openOcr && remaining > 0) {
          try {
            deadline ??= new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("OCR timeout")), 8000);
            });
            if (!ocr) {
              const pending = openOcr();
              try {
                ocr = await Promise.race([pending, deadline]);
              } catch (error) {
                void pending
                  .then((late) => late.close())
                  .catch(() => undefined);
                throw error;
              }
            }
            const recognized = await Promise.race([
              ocr.recognize(page),
              deadline,
            ]);
            const scan = { page: n, text: recognized.trim() };
            const size =
              new TextEncoder().encode(JSON.stringify(scan)).length + 1;
            if (scan.text && size <= remaining) {
              scans.push(scan);
              remaining -= size;
            }
          } catch {
            // A missing OCR asset must not block sending the original PDF.
            openOcr = undefined;
          }
        }
      }
      page.cleanup();
    }
    return { file, metadata, texts, emptyPages, scans };
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException")
      throw new PdfError("PDF wymaga hasła. Wybierz odblokowaną kopię.");
    throw new PdfError(
      "Nie udało się odczytać PDF. Sprawdź, czy dokument nie jest uszkodzony.",
      { cause: error },
    );
  } finally {
    clearTimeout(timer);
    await ocr?.close().catch(() => undefined);
    await task.destroy();
  }
}
export type PdfSelection = Awaited<ReturnType<typeof readPdf>>;
