import pino from "pino";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { FakeLlm } from "./fakeLlm.js";

const logger = pino({ level: "silent" });
const hotel = { id: "lumen-sg", name: "Lumen Boutique Hotel", timezone: "+08:00" };
const post = (app: ReturnType<typeof createApp>, body: string) =>
  app.request("/handover", { method: "POST", headers: { "content-type": "application/json" }, body });

describe("POST /handover", () => {
  const app = createApp({ llm: new FakeLlm(), logger });

  it("rejects malformed JSON with 400", async () => {
    expect((await post(app, "{not json")).status).toBe(400);
  });
  it("rejects invalid dates, timestamps and field types with 4xx", async () => {
    const bad = [
      { hotel, events: [], proseText: "", morningDate: "2026-02-30" },
      { hotel, events: [{ id: "e1", timestamp: "yesterday", type: "x", description: "d", status: "resolved" }], proseText: "", morningDate: "2026-05-30" },
      { hotel, events: "none", proseText: "", morningDate: "2026-05-30" },
      { hotel: { ...hotel, timezone: "Asia/Singapore" }, events: [], proseText: "", morningDate: "2026-05-30" },
    ];
    for (const b of bad) {
      const res = await post(app, JSON.stringify(b));
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    }
  });
  it("returns the empty-feed warning for the example request", async () => {
    const res = await post(app, JSON.stringify({ hotel, events: [], proseText: "", morningDate: "2026-05-30" }));
    expect(res.status).toBe(200);
    expect((await res.json()).warnings).toEqual(["No input received; verify the feed."]);
  });
  it("returns 502 when generation fails", async () => {
    const failing = createApp({ llm: new FakeLlm(undefined, undefined, true), logger });
    const res = await post(failing, JSON.stringify({ hotel, events: [], proseText: "- something happened", morningDate: "2026-05-30" }));
    expect(res.status).toBe(502);
    expect(await res.json()).not.toHaveProperty("items");
  });
  it("returns 503 when no model is configured and there is input", async () => {
    const noModel = createApp({ llm: null, logger });
    const res = await post(noModel, JSON.stringify({ hotel, events: [], proseText: "- something", morningDate: "2026-05-30" }));
    expect(res.status).toBe(503);
  });
});
