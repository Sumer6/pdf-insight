import { once } from "node:events";
import { expect, test, vi, onTestFinished } from "vitest";
import { createApp } from "./app.ts";
import { type Generate, format, ApiError } from "./analysis.ts";
import { maxBytes } from "../shared/upload.ts";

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
    entities: { people: [], organizations: [] },
    amounts: [],
    dates: [],
    keywords: [],
  },
});
async function setup(limit = 10) {
  const generate = vi.fn<Generate>().mockResolvedValue(valid);
  const server = createApp(generate, limit).listen(0, "127.0.0.1");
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
  return { post, generate, url };
}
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
test("accepts a 51-page PDF and preserves its page count", async () => {
  const { post, generate } = await setup();
  const response = await post(blankPdf(51));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ document: { pages: 51 } });
  expect(generate).toHaveBeenCalledTimes(1);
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
  expect(generate.mock.calls.map((call) => call[1])).toEqual([false, true]);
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
  const { post, generate } = await setup(0);
  expect((await post()).status).toBe(503);
  expect(generate).not.toHaveBeenCalled();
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
