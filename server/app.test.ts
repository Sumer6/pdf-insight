import { once } from "node:events";
import { expect, test } from "vitest";
import { app } from "./app.ts";

test("GET /api/health responds without OpenAI credentials", async () => {
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing TCP address");
    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  } finally {
    await server[Symbol.asyncDispose]();
  }
});
