import express from "express";
import OpenAI from "openai";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { metadataSchema } from "../shared/analysis.ts";
import { maxBytes, pdfSignature } from "../shared/upload.ts";
import { analyze, ApiError, type Generate } from "./analysis.ts";

async function inspect(data: Buffer, name: string) {
  if (!Buffer.isBuffer(data) || data.subarray(0, 5).toString() !== pdfSignature)
    throw new ApiError(400, "Nieprawidłowy nagłówek PDF.");
  const task = getDocument({ data: new Uint8Array(data), stopAtErrors: true });
  try {
    const pdf = await task.promise;
    return metadataSchema.parse({
      fileName: decodeURIComponent(name),
      pages: pdf.numPages,
    });
  } catch (error) {
    throw new ApiError(
      400,
      "Sprawdź nazwę pliku, poprawność PDF i zabezpieczenie hasłem.",
      { cause: error },
    );
  } finally {
    await task.destroy();
  }
}

export function analysisRouter(request: Generate, dailyLimit: number) {
  const router = express.Router();
  let active = 0,
    calls = 0,
    day = 0,
    minute = 0;
  const clients = new Map<string, number>();
  const limited: Generate = (pdf, retry, signal) => {
    const today = Math.floor(Date.now() / 86400000);
    if (day !== today) {
      calls = 0;
      day = today;
    }
    if (!Number.isSafeInteger(dailyLimit) || dailyLimit <= 0)
      throw new ApiError(503, "Analiza AI jest wyłączona.");
    if (calls >= dailyLimit)
      throw new ApiError(
        429,
        "Dzienny limit analiz został wyczerpany. Spróbuj po północy czasu UTC.",
      );
    calls++;
    return request(pdf, retry, signal);
  };
  router.use((req, res, next) => {
    const origin = req.get("Origin");
    const local =
      process.env.NODE_ENV === "development" &&
      /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin ?? "");
    if (origin && origin !== "https://sumer6.github.io" && !local)
      throw new ApiError(403, "Niedozwolone źródło żądania.");
    if (origin)
      res.vary("Origin").set({
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Content-Type, X-File-Name",
        "Access-Control-Allow-Methods": "POST",
      });
    res.set("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  router.post(
    "/",
    (req, res, next) => {
      if (!req.is("application/pdf"))
        throw new ApiError(415, "Wymagany jest plik PDF.");
      const now = Math.floor(Date.now() / 60000);
      if (minute !== now) {
        minute = now;
        clients.clear();
      }
      const ip = req.ip ?? "unknown";
      const count = clients.get(ip) ?? 0;
      if (active >= 5)
        throw new ApiError(
          429,
          "Serwer jest teraz zajęty. Spróbuj ponownie za chwilę.",
        );
      if (count >= 5)
        throw new ApiError(
          429,
          "Zbyt wiele prób w krótkim czasie. Spróbuj ponownie za minutę.",
        );
      clients.set(ip, count + 1);
      active++;
      res.once("close", () => {
        active--;
      });
      next();
    },
    express.raw({ type: "application/pdf", limit: maxBytes, inflate: false }),
    async (req, res) => {
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(28000),
      ]);
      const metadata = await inspect(req.body, req.get("X-File-Name") ?? "");
      res.json(await analyze(req.body, metadata, limited, signal));
    },
  );
  return router;
}

export const handleError: express.ErrorRequestHandler = (
  error: unknown,
  _req,
  res,
  _next,
) => {
  if (res.headersSent) {
    _next(error);
    return;
  }
  if (error instanceof ApiError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof OpenAI.RateLimitError) {
    res
      .status(429)
      .json({ error: "Usługa AI jest przeciążona. Spróbuj później." });
    return;
  }
  if (
    error instanceof OpenAI.APIConnectionTimeoutError ||
    error instanceof OpenAI.APIUserAbortError ||
    error instanceof DOMException
  ) {
    res.status(504).json({ error: "Przekroczono czas analizy." });
    return;
  }
  if (
    error instanceof Error &&
    "status" in error &&
    !(error instanceof OpenAI.APIError)
  ) {
    if (error.status === 413) {
      res.status(413).json({ error: "Plik przekracza limit 10 MB." });
      return;
    }
    res.status(400).json({ error: "Nieprawidłowe żądanie." });
    return;
  }
  res
    .status(502)
    .json({ error: "Nie udało się wykonać analizy. Spróbuj ponownie." });
};
