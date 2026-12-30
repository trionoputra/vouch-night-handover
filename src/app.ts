import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import pino, { type Logger } from "pino";
import { generateHandover } from "./handover.js";
import { GenerationError, type Llm } from "./llm.js";
import { HandoverRequestSchema } from "./schema.js";

export function createApp(opts: { llm: Llm | null; logger?: Logger; publicDir?: string; dataDir?: string }) {
  const logger = opts.logger ?? pino({ level: process.env.LOG_LEVEL ?? "info" });
  const app = new Hono();

  app.get("/health", (c) => c.json({ ok: true, model: opts.llm?.model ?? null }));

  // The sample feed, so the browser view (and reviewers) can build a request without copying files around.
  app.get("/sample", (c) => {
    const dir = opts.dataDir ?? "data";
    const events = JSON.parse(readFileSync(`${dir}/events.json`, "utf8"));
    const proseText = readFileSync(`${dir}/night-logs.md`, "utf8");
    return c.json({ hotel: events.hotel, events: events.events, proseText });
  });

  app.post("/handover", async (c) => {
    const requestId = c.req.header("x-request-id") ?? randomUUID();
    c.header("x-request-id", requestId);

    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      logger.warn({ requestId, reason: "malformed_json" }, "rejected request");
      return c.json({ error: "Request body is not valid JSON.", requestId }, 400);
    }
    const parsed = HandoverRequestSchema.safeParse(body);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      logger.warn({ requestId, reason: "invalid_request", issues }, "rejected request");
      return c.json({ error: "Invalid request.", issues, requestId }, 422);
    }

    const req = parsed.data;
    const log = logger.child({ requestId, hotelId: req.hotel.id, morningDate: req.morningDate });
    const started = Date.now();
    const hasInput = req.events.length > 0 || req.proseText.trim().length > 0;
    if (!opts.llm && hasInput) {
      log.error({ step: "config", reason: "no_model_configured" }, "cannot generate");
      return c.json({ error: "Handover generation is not configured on this server (no model API key).", requestId }, 503);
    }
    try {
      const result = await generateHandover(req, opts.llm!, log);
      log.info({ step: "done", items: result.items.length, warnings: result.warnings.length, ms: Date.now() - started }, "handover generated");
      return c.json({ ...result, requestId });
    } catch (err) {
      const step = err instanceof GenerationError ? err.step : "unknown";
      log.error({ step, reason: (err as Error).message, ms: Date.now() - started }, "handover generation failed");
      return c.json({ error: "Handover generation failed. This is not an empty handover; please retry.", step, requestId }, 502);
    }
  });

  const publicDir = opts.publicDir ?? "public";
  app.get("/", (c) => c.html(readFileSync(`${publicDir}/index.html`, "utf8")));
  app.get("/app.js", (c) => {
    c.header("content-type", "text/javascript; charset=utf-8");
    return c.body(readFileSync(`${publicDir}/app.js`, "utf8"));
  });

  return app;
}
