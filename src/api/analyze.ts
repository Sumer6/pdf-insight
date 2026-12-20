import { analysisSchema } from "../../shared/analysis";
import type { PdfSelection } from "../lib/pdf";

export async function analyzePdf({ file, metadata, scans }: PdfSelection) {
  const base = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");
  const signal = AbortSignal.timeout(35000);
  let response: Response;
  let body: unknown;
  try {
    const form = new FormData();
    if (scans.length) {
      form.append(
        "pdf",
        file.slice(0, file.size, "application/pdf"),
        "document.pdf",
      );
      form.append("ocr", JSON.stringify(scans));
    }
    response = await fetch(base + "/api/analyze", {
      method: "POST",
      headers: {
        ...(!scans.length && { "Content-Type": "application/pdf" }),
        "X-File-Name": encodeURIComponent(file.name),
      },
      body: scans.length ? form : file,
      signal,
      redirect: "error",
    });
    body = await response.json();
  } catch (cause) {
    throw new Error(
      signal.aborted
        ? "Przekroczono czas oczekiwania na analizę."
        : "Nie udało się połączyć z usługą analizy.",
      { cause },
    );
  }
  if (!response.ok) {
    if (
      body &&
      typeof body === "object" &&
      "error" in body &&
      typeof body.error === "string"
    )
      throw new Error(body.error);
    throw new Error("Nie udało się przeanalizować dokumentu.");
  }
  const parsed = analysisSchema.safeParse(body);
  if (
    !parsed.success ||
    parsed.data.document.fileName !== metadata.fileName ||
    parsed.data.document.pages !== metadata.pages
  )
    throw new Error("Otrzymano nieprawidłowy wynik analizy.");
  return parsed.data;
}
