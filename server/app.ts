import express from "express";

import { generate } from "./analysis.ts";
import { analysisRouter, handleError } from "./routes.ts";

export function createApp(
  request = generate,
  limit = Number(process.env.OPENAI_DAILY_CALLS),
) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok" });
  });
  app.use("/api/analyze", analysisRouter(request, limit));
  app.use(handleError);
  return app;
}
export const app = createApp();
