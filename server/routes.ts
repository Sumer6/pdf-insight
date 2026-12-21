import { pageText } from "../shared/pageText.ts";
import express from "express";
import { isIP } from "node:net";
import OpenAI from "openai";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { metadataSchema } from "../shared/analysis.ts";
import {
  maxBytes,
  pdfSignature,
  maxOcrBytes,
  type Scan,
} from "../shared/upload.ts";
import { z } from "zod";
import { analyze, ApiError, type Generate, type Attempt } from "./analysis.ts";
import {
  analyzeLong,
  callsForLongDocument,
  longDocumentPages,
  maxPages,
  type Synthesize,
} from "./chunking.ts";
import { analyzeScanPages, findScanPages, mergeScanResult } from "./scans.ts";

const scanSchema = z.array(
  z.strictObject({ page: z.int().positive(), text: z.string().trim().min(1) }),
);
async function unpack(
  body: Buffer,
  contentType: string,
): Promise<{ pdf: Buffer; scans: Scan[] }> {
  if (!Buffer.isBuffer(body)) throw new ApiError(400, "Brak dokumentu.");
  if (body.length <= maxBytes && contentType.startsWith("application/pdf"))
    return { pdf: body, scans: [] };
  if (contentType.startsWith("application/pdf"))
    throw new ApiError(413, "Plik przekracza limit 10 MB.");
  try {
    const form = await new Response(new Uint8Array(body), {
      headers: { "Content-Type": contentType },
    }).formData();
    const file = form.get("pdf");
    const raw = form.get("ocr");
    if (
      !(file instanceof File) ||
      file.type !== "application/pdf" ||
      typeof raw !== "string" ||
      Buffer.byteLength(raw) > maxOcrBytes ||
      Array.from(form.keys()).length !== 2
    )
      throw new Error();
    if (file.size > maxBytes)
      throw new ApiError(413, "Plik przekracza limit 10 MB.");
    const scans = scanSchema.parse(JSON.parse(raw));
    if (new Set(scans.map((s) => s.page)).size !== scans.length)
      throw new Error();
    return { pdf: Buffer.from(await file.arrayBuffer()), scans };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "Nieprawidłowe dane skanu.");
  }
}

async function inspect(data: Buffer, name: string) {
  if (!Buffer.isBuffer(data) || data.subarray(0, 5).toString() !== pdfSignature)
    throw new ApiError(400, "Nieprawidłowy nagłówek PDF.");
  const task = getDocument({ data: new Uint8Array(data), stopAtErrors: true });
  try {
    const pdf = await task.promise;
    const metadata = metadataSchema.parse({
      fileName: decodeURIComponent(name),
      pages: pdf.numPages,
    });
    async function readPage(n: number) {
      const page = await pdf.getPage(n);
      try {
        const content = await page.getTextContent();
        const text = pageText(content.items);
        return text;
      } finally {
        page.cleanup();
      }
    }
    return { metadata, readPage, close: () => task.destroy() };
  } catch (error) {
    await task.destroy();
    throw new ApiError(
      400,
      "Sprawdź nazwę pliku, poprawność PDF i zabezpieczenie hasłem.",
      { cause: error },
    );
  }
}

export type Report = (metrics: {
  event: "analysis";
  status: number;
  totalMs: number;
  inspectMs: number;
  attempts: Attempt[];
}) => void;
export function analysisRouter(
  request: Generate,
  dailyLimit: number,
  report: Report,
  synthesize: Synthesize,
) {
  const router = express.Router();
  let active = 0,
    calls = 0,
    day = 0,
    minute = 0;
  const clients = new Map<string, number>();
  // Throws unless `needed` AI calls are still available today.
  function checkAllowance(needed: number) {
    const today = Math.floor(Date.now() / 86400000);
    if (day !== today) {
      calls = 0;
      day = today;
    }
    if (!Number.isSafeInteger(dailyLimit) || dailyLimit <= 0)
      throw new ApiError(503, "Analiza AI jest wyłączona.");
    if (calls + needed > dailyLimit)
      throw new ApiError(
        429,
        "Dzienny limit analiz został wyczerpany. Spróbuj po północy czasu UTC.",
      );
  }
  const limited: Generate = (pdf, retry, signal, recordUsage, scans) => {
    checkAllowance(1);
    calls++;
    return request(pdf, retry, signal, recordUsage, scans);
  };
  // The scanned page supplement runs only while one more call stays free
  // for a retry of the main analysis.
  const limitedScan: Generate = (pdf, retry, signal, recordUsage, scans) => {
    checkAllowance(2);
    calls++;
    return request(pdf, retry, signal, recordUsage, scans);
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
      if (!req.is(["application/pdf", "multipart/form-data"]))
        throw new ApiError(415, "Wymagany jest plik PDF.");
      const now = Math.floor(Date.now() / 60000);
      if (minute !== now) {
        minute = now;
        clients.clear();
      }
      // Railway's public HTTP edge supplies the client IP.
      const realIp = process.env.RAILWAY_SERVICE_ID && req.get("X-Real-IP");
      const ip = realIp && isIP(realIp) ? realIp : (req.ip ?? "unknown");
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
      const start = performance.now();
      const metrics = {
        event: "analysis" as const,
        status: 0,
        totalMs: 0,
        inspectMs: 0,
        attempts: [] as Attempt[],
      };
      res.locals.metrics = metrics;
      res.once("close", () => {
        active--;
        metrics.totalMs = Math.round(performance.now() - start);
        metrics.status = res.writableFinished ? res.statusCode : 499;
        report(metrics);
      });
      next();
    },
    express.raw({
      type: ["application/pdf", "multipart/form-data"],
      limit: maxBytes + maxOcrBytes + 4096,
      inflate: false,
    }),
    async (req, res) => {
      const controller = new AbortController();
      res.once("close", () => controller.abort());
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(28000),
      ]);
      const metrics: Parameters<Report>[0] = res.locals.metrics;
      const start = performance.now();
      const { pdf, scans } = await unpack(
        req.body,
        req.get("content-type") ?? "",
      );
      const { metadata, readPage, close } = await inspect(
        pdf,
        req.get("X-File-Name") ?? "",
      ).finally(() => {
        metrics.inspectMs = Math.round(performance.now() - start);
      });
      try {
        if (metadata.pages > maxPages)
          throw new ApiError(413, "Dokument przekracza limit 100 stron.");
        for (const scan of scans) {
          signal.throwIfAborted();
          if (scan.page > metadata.pages || (await readPage(scan.page)))
            throw new ApiError(400, "Nieprawidłowy numer strony skanu.");
        }
        if (metadata.pages > longDocumentPages && !scans.length) {
          // Reserve every call up front so parallel requests cannot waste them.
          const needed = callsForLongDocument(metadata.pages);
          checkAllowance(needed);
          calls += needed;
          res.json(
            await analyzeLong(
              pdf,
              metadata,
              request,
              signal,
              metrics.attempts,
              readPage,
              synthesize,
            ),
          );
        } else {
          const scanPages = scans.length
            ? []
            : await findScanPages(metadata.pages, readPage);
          // The main call starts first, so it takes the daily allowance first.
          const [result, scanResult] = await Promise.all([
            analyze(
              pdf,
              metadata,
              limited,
              signal,
              metrics.attempts,
              readPage,
              scans,
            ),
            scanPages.length
              ? analyzeScanPages(
                  pdf,
                  metadata,
                  scanPages,
                  limitedScan,
                  signal,
                  metrics.attempts,
                )
              : undefined,
          ]);
          res.json(
            scanResult
              ? mergeScanResult(result, scanResult, scanPages)
              : result,
          );
        }
      } finally {
        await close();
      }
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
