import { app } from "./app.ts";

const server = app.listen(Number(process.env.PORT ?? 3000));
server.requestTimeout = 30000;
server.headersTimeout = 15000;
