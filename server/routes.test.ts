import OpenAI from "openai";
import { once } from "node:events";
import { expect, test, vi, onTestFinished } from "vitest";
import { createApp } from "./app.ts";
import { type Generate, format, ApiError } from "./analysis.ts";
import { maxBytes } from "../shared/upload.ts";
import { PDFDocument, StandardFonts } from "pdf-lib";

// Page 1 has a text layer, page 2 imitates a scan without one.
async function mixedPdf() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText("Umowa testowa", { x: 50, y: 700, font });
  doc.addPage();
  return Buffer.from(await doc.save());
}

function blankPdf(count = 1) {
  const kids = Array.from({ length: count }, (_, i) => `${i + 3} 0 R`);
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${count} >>`,
    ...kids.map(
      () =>
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> >>",
    ),
  ];
  let body = "%PDF-1.4\n";
  const size = objects.length + 1;
  let table = `xref\n0 ${size}\n0000000000 65535 f \n`;
  objects.forEach((value, i) => {
    table += String(body.length).padStart(10, "0") + " 00000 n \n";
    body += i + 1 + " 0 obj\n" + value + "\nendobj\n";
  });
  return (
    body +
    table +
    `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n` +
    body.length +
    "\n%%EOF"
  );
}
const valid = JSON.stringify({
  unreadablePages: [],
  result: {
    document: { type: "inne", title: null, date: null, language: "pl" },
    summary: "Ala ma kota. Kot ma dom. Dom jest duży.",
    keyPoints: ["Ala", "Kot", "Dom"],
    entities: { people: [], organizationCandidates: [] },
    amounts: [],
    dates: [],
    keywords: [],
  },
});
async function setup(limit = 10) {
  const generate = vi.fn<Generate>().mockResolvedValue(valid);
  const report = vi.fn();
  const synthesize = vi.fn().mockResolvedValue({
    summary: "Całość opisuje dom. Kot ma dom. Dom jest duży.",
    keyPoints: ["Dom", "Kot", "Całość"],
  });
  const server = createApp(generate, limit, report, synthesize).listen(
    0,
    "127.0.0.1",
  );
  onTestFinished(async () => {
    await server[Symbol.asyncDispose]();
  });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing address");
  const url = "http://127.0.0.1:" + address.port + "/api/analyze";
  const post = (
    body: BodyInit = blankPdf(),
    headers: Record<string, string> = {},
  ) =>
    fetch(url, {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/pdf",
        "X-File-Name": encodeURIComponent("Załącznik.pdf"),
        ...headers,
      },
    });
  return { post, generate, url, report, synthesize };
}
test.each([
  ["private text", "invalid_json"],
  ["{}", "invalid_schema"],
])("records only safe timings for retry %#", async (raw, reason) => {
  const { generate, post, report } = await setup();
  generate.mockResolvedValueOnce(raw);
  expect((await post()).status).toBe(200);
  expect(report).toHaveBeenCalledExactlyOnceWith({
    event: "analysis",
    status: 200,
    totalMs: expect.any(Number),
    inspectMs: expect.any(Number),
    attempts: [
      { ms: expect.any(Number), outcome: reason },
      { ms: expect.any(Number), outcome: "success" },
    ],
  });
});
test("maps a stray timeout exception to 504 without exposing it or retrying", async () => {
  const { generate, post, report } = await setup();
  generate.mockRejectedValue(new DOMException("private text", "TimeoutError"));
  expect((await post()).status).toBe(504);
  expect(report).toHaveBeenCalledExactlyOnceWith({
    event: "analysis",
    status: 504,
    totalMs: expect.any(Number),
    inspectMs: expect.any(Number),
    // Real timeouts are recorded as sdk_timeout or deadline.
    attempts: [{ ms: expect.any(Number), outcome: "error" }],
  });
});
test("strict output and trusted PDF metadata", async () => {
  const { post, generate } = await setup();
  const res = await post();
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({
    document: { pages: 1, fileName: "Załącznik.pdf" },
  });
  expect(generate).toHaveBeenCalledTimes(1);
  expect(format.strict).toBe(true);
});
test("analyzes a 51-page PDF in parts and preserves its page count", async () => {
  const { post, generate, synthesize } = await setup();
  const response = await post(blankPdf(51));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    document: { pages: 51 },
    summary: "Całość opisuje dom. Kot ma dom. Dom jest duży.",
  });
  expect(generate).toHaveBeenCalledTimes(6);
  expect(synthesize).toHaveBeenCalledOnce();
});
test("rejects a long PDF before any call when the daily allowance is too small", async () => {
  const { post, generate, synthesize } = await setup(3);
  expect((await post(blankPdf(31))).status).toBe(429);
  expect(generate).not.toHaveBeenCalled();
  expect(synthesize).not.toHaveBeenCalled();
});
test("rejects documents over 100 pages before any call", async () => {
  const { post, generate } = await setup();
  const response = await post(blankPdf(101));
  expect(response.status).toBe(413);
  expect(await response.json()).toEqual({
    error: "Dokument przekracza limit 100 stron.",
  });
  expect(generate).not.toHaveBeenCalled();
});
test("reserves exactly one call per part plus one for the summary", async () => {
  const { post, generate, synthesize } = await setup(5);
  expect((await post(blankPdf(31))).status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(4);
  expect(synthesize).toHaveBeenCalledOnce();
  expect((await post()).status).toBe(429);
});
test("keeps a 30-page PDF in a single request", async () => {
  const { post, generate, synthesize } = await setup();
  expect((await post(blankPdf(30))).status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(1);
  expect(synthesize).not.toHaveBeenCalled();
});
test("rejects bad input before generation", async () => {
  const { post, generate } = await setup();
  expect((await post("bad")).status).toBe(400);
  expect((await post(undefined, { "X-File-Name": "../a.pdf" })).status).toBe(
    400,
  );
  expect((await post(undefined, { "Content-Type": "text/plain" })).status).toBe(
    415,
  );
  expect((await post(new Uint8Array(maxBytes + 1))).status).toBe(413);
  // Exactly 10 MB passes the size limit and fails only on the PDF header.
  expect((await post(new Uint8Array(maxBytes))).status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
});
test("allows only the demo origin in production", async () => {
  const { post, url, generate } = await setup();
  const origin = "https://sumer6.github.io";
  const res = await fetch(url, { method: "OPTIONS", headers: { origin } });
  expect(res.headers.get("access-control-allow-origin")).toBe(origin);
  expect(
    (await post(undefined, { origin: origin + ".example.org" })).status,
  ).toBe(403);
  expect(generate).not.toHaveBeenCalled();
});
test("retries malformed JSON once", async () => {
  const { post, generate } = await setup();
  generate.mockResolvedValueOnce("{");
  expect((await post()).status).toBe(200);
  expect(generate.mock.calls.map((call) => call[1])).toEqual([
    false,
    { reason: "invalid_json" },
  ]);
});
test("stops after two invalid outputs", async () => {
  const { post, generate } = await setup();
  generate.mockResolvedValue("{}");
  expect((await post()).status).toBe(502);
  expect(generate).toHaveBeenCalledTimes(2);
});
test("five concurrent requests occupy all slots without queuing a sixth", async () => {
  const { post, generate } = await setup();
  let release!: (value: string) => void;
  const gate = new Promise<string>((resolve) => {
    release = resolve;
  });
  generate.mockImplementation(() => gate);
  const pending = Array.from({ length: 5 }, () => post());
  try {
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(5), {
      timeout: 2500,
    });
    const busy = await post();
    expect(busy.status).toBe(429);
    expect(await busy.text()).toContain("Spróbuj ponownie za chwilę");
  } finally {
    release(valid);
    await Promise.all(pending);
  }
  expect(generate).toHaveBeenCalledTimes(5);
});

test("retry cannot bypass the daily allowance", async () => {
  const { post, generate } = await setup(1);
  generate.mockResolvedValue("{}");
  expect((await post()).status).toBe(429);
  expect(generate).toHaveBeenCalledTimes(1);
});
test("zero allowance disables generation", async () => {
  const { post, generate, report } = await setup(0);
  expect((await post()).status).toBe(503);
  expect(generate).not.toHaveBeenCalled();
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({ attempts: [] }),
  );
});
test("records SDK timeout separately from the overall deadline", async () => {
  const { generate, post, report } = await setup();
  generate.mockRejectedValue(new OpenAI.APIConnectionTimeoutError());
  expect((await post()).status).toBe(504);
  expect(report).toHaveBeenCalledWith(
    expect.objectContaining({
      attempts: [{ ms: expect.any(Number), outcome: "sdk_timeout" }],
    }),
  );
});
test.each([
  [new DOMException("private", "TimeoutError"), 504],
  [new Error("private"), 502],
  [new ApiError(422, "Odmowa"), 422],
] as const)("handles upstream errors %#", async (error, status) => {
  const { post, generate } = await setup();
  generate.mockRejectedValue(error);
  const res = await post();
  expect(res.status).toBe(status);
  expect(await res.text()).not.toContain("private");
  expect(generate).toHaveBeenCalledTimes(1);
});

test("returns only unreadable pages reported by AI within the PDF range", async () => {
  const { post, generate } = await setup();
  const output = JSON.parse(valid);
  generate
    .mockResolvedValueOnce(JSON.stringify({ ...output, unreadablePages: [3] }))
    .mockResolvedValueOnce(JSON.stringify({ ...output, unreadablePages: [2] }));
  const response = await post(blankPdf(2));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ unreadablePages: [2] });
  expect(generate).toHaveBeenCalledTimes(2);
});
test("converts printed amounts and flags pages without text", async () => {
  const { post, generate } = await setup();
  const output = JSON.parse(valid);
  output.result.amounts = [
    { printed: "45 670,00", page: 1, currency: "PLN", context: "Opłata" },
  ];
  generate.mockResolvedValue(JSON.stringify(output));
  const response = await post();
  expect(await response.json()).toMatchObject({
    amounts: [
      {
        value: 45670,
        currency: "PLN",
        context: "Opłata",
        page: 1,
        verifiedInText: false,
      },
    ],
  });
});
test("a local amount problem preserves other fields even at the last available call", async () => {
  const { post, generate } = await setup(1);
  const output = JSON.parse(valid);
  output.result.amounts = [
    { printed: "97%", page: 1, currency: "EUR", context: "Uptime" },
  ];
  generate.mockResolvedValue(JSON.stringify(output));
  const response = await post();
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(data).toMatchObject({
    amounts: [],
    omittedAmounts: [{ page: 1, count: 1 }],
    summary: output.result.summary,
  });
  expect(JSON.stringify(data)).not.toContain("97%");
  expect(generate).toHaveBeenCalledTimes(1);
});

test("accepts only a PDF body, not the old multipart upload with OCR text", async () => {
  const { url, generate } = await setup();
  const form = new FormData();
  form.append(
    "pdf",
    new Blob([blankPdf()], { type: "application/pdf" }),
    "test.pdf",
  );
  form.append("ocr", JSON.stringify([{ page: 1, text: "Oferta 123,45 EUR" }]));
  const response = await fetch(url, {
    method: "POST",
    body: form,
    headers: { "X-File-Name": "test.pdf" },
  });
  expect(response.status).toBe(415);
  expect(generate).not.toHaveBeenCalled();
});
test.each([true, false])(
  "isolates IP limits behind Railway only when configured (%s)",
  async (railway) => {
    // Keep requests in one rate-limit window even at a minute boundary.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.stubEnv("RAILWAY_SERVICE_ID", railway ? "test-service" : undefined);
    onTestFinished(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });
    const { post } = await setup();
    const first = { "X-Real-IP": "192.0.2.1" };
    for (let i = 0; i < 5; i++)
      expect((await post(undefined, first)).status).toBe(200);
    expect(
      (await post(undefined, { ...first, "X-Forwarded-For": "192.0.2.7" }))
        .status,
    ).toBe(429);
    expect((await post(undefined, { "X-Real-IP": "192.0.2.2" })).status).toBe(
      railway ? 200 : 429,
    );
  },
);

test("reads scanned pages of a mixed PDF in a parallel call and merges their amounts", async () => {
  const { post, generate } = await setup();
  const scan = JSON.parse(valid);
  scan.result.amounts = [
    { printed: "13 100,00", page: 1, currency: "PLN", context: "Nowa stawka" },
  ];
  generate
    .mockResolvedValueOnce(valid)
    .mockResolvedValueOnce(JSON.stringify(scan));
  const response = await post(await mixedPdf());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    document: { pages: 2 },
    amounts: [
      {
        value: 13100,
        currency: "PLN",
        page: 2,
        verifiedInText: false,
      },
    ],
  });
  expect(generate).toHaveBeenCalledTimes(2);
});
test("returns the main result when no call is left for the scanned pages", async () => {
  const { post, generate } = await setup(1);
  const response = await post(await mixedPdf());
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(1);
});
test("leaves the last daily call for a retry of the main analysis", async () => {
  const { post, generate } = await setup(2);
  const invalid = JSON.stringify({
    ...JSON.parse(valid),
    unreadablePages: [3],
  });
  generate
    .mockImplementationOnce(
      () =>
        new Promise<string>((resolve) =>
          setTimeout(() => resolve(invalid), 200),
        ),
    )
    .mockResolvedValue(valid);
  const response = await post(await mixedPdf());
  expect(response.status).toBe(200);
  expect(generate).toHaveBeenCalledTimes(2);
});
test("retries the scanned page call once when its first answer is invalid", async () => {
  const { post, generate } = await setup();
  const scan = JSON.parse(valid);
  scan.result.amounts = [
    { printed: "13 100,00", page: 1, currency: "PLN", context: "Nowa stawka" },
  ];
  generate
    .mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => setTimeout(() => resolve(valid), 200)),
    )
    .mockResolvedValueOnce(
      JSON.stringify({ ...JSON.parse(valid), unreadablePages: [3] }),
    )
    .mockResolvedValueOnce(JSON.stringify(scan));
  const response = await post(await mixedPdf());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    amounts: [{ value: 13100, page: 2, verifiedInText: false }],
  });
  expect(generate).toHaveBeenCalledTimes(3);
});

test("marks a date that the PDF text does not contain", async () => {
  const { post, generate } = await setup();
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage().drawText("Umowa z dnia 12.03.2026", { x: 50, y: 700, font });
  const output = JSON.parse(valid);
  output.result.dates = [
    { date: "2026-03-12", context: "Zawarcie umowy" },
    { date: "2026-06-03", context: "Wcześniejsza umowa" },
  ];
  generate.mockResolvedValue(JSON.stringify(output));
  const response = await post(Buffer.from(await doc.save()));
  expect(response.status).toBe(200);
  expect((await response.json()).dates).toEqual([
    { date: "2026-03-12", context: "Zawarcie umowy", verifiedInText: true },
    {
      date: "2026-06-03",
      context: "Wcześniejsza umowa",
      verifiedInText: false,
    },
  ]);
});

test("marks dates missing from the text of a long PDF", async () => {
  const { post, generate } = await setup();
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 31; n++)
    doc.addPage().drawText(n === 31 ? "Koniec 12.03.2026" : `Strona ${n}`, {
      x: 50,
      y: 700,
      font,
    });
  const output = JSON.parse(valid);
  output.result.dates = [
    { date: "2026-03-12", context: "Zawarcie umowy" },
    { date: "2026-06-03", context: "Wcześniejsza umowa" },
  ];
  generate.mockResolvedValue(JSON.stringify(output));
  const response = await post(Buffer.from(await doc.save()));
  expect(response.status).toBe(200);
  expect((await response.json()).dates).toEqual([
    { date: "2026-03-12", context: "Zawarcie umowy", verifiedInText: true },
    {
      date: "2026-06-03",
      context: "Wcześniejsza umowa",
      verifiedInText: false,
    },
  ]);
});
