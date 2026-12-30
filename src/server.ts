import { serve } from "@hono/node-server";
import pino from "pino";
import { createApp } from "./app.js";
import { AnthropicLlm } from "./llm.js";

const logger = pino({ level: process.env.LOG_LEVEL ?? "info" });
const model = process.env.LLM_MODEL ?? "claude-opus-5-6";
const llm = process.env.ANTHROPIC_API_KEY ? new AnthropicLlm(model) : null;
if (!llm) logger.warn("ANTHROPIC_API_KEY is not set; POST /handover will return 503 for non-empty input");

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: createApp({ llm, logger }).fetch, port }, () => logger.info({ port, model }, "listening"));
