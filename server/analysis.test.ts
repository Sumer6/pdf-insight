import { afterEach, expect, test, vi } from "vitest";
import { generate } from "./analysis.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.each(["completed", "incomplete", "refusal"])(
  "Responses API request and %s outcome",
  async (outcome) => {
    vi.stubEnv("OPENAI_API_KEY", "test-only");
    const send = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        object: "response",
        status: outcome === "incomplete" ? "incomplete" : "completed",
        output: [
          {
            type: "message",
            content: [
              outcome === "refusal"
                ? { type: "refusal", refusal: "no" }
                : { type: "output_text", text: "{}" },
            ],
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", send);
    const pdf = Buffer.from("%PDF-test");
    const task = generate(pdf, false, new AbortController().signal);
    if (outcome === "completed") await expect(task).resolves.toBe("{}");
    else
      await expect(task).rejects.toMatchObject({
        status: outcome === "refusal" ? 422 : 502,
      });
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(send.mock.calls[0][1]?.body))).toMatchObject({
      store: false,
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_file",
              filename: "document.pdf",
              file_data:
                "data:application/pdf;base64," + pdf.toString("base64"),
            },
          ],
        },
      ],
      text: { format: { type: "json_schema", strict: true } },
    });
  },
);
