import { describe, expect, it } from "vitest";
import { isValidDate, isValidTimestamp, morningCutoffMs, shiftMorningOf } from "../src/time.js";

describe("shift boundaries", () => {
  it("puts a late-evening event into the next morning's handover", () => {
    expect(shiftMorningOf("2026-05-25T23:14:00+08:00", "+08:00")).toBe("2026-05-26");
  });
  it("keeps an early-morning event on the same morning", () => {
    expect(shiftMorningOf("2026-05-30T05:15:00+08:00", "+08:00")).toBe("2026-05-30");
  });
  it("treats 07:00 and later as after the shift", () => {
    expect(shiftMorningOf("2026-05-30T07:00:00+08:00", "+08:00")).toBe("2026-05-31");
  });
  it("uses the hotel timezone, not the timestamp's own offset", () => {
    // 22:30 UTC on the 29th is 06:30 on the 30th in Singapore
    expect(shiftMorningOf("2026-05-29T22:30:00Z", "+08:00")).toBe("2026-05-30");
  });
  it("computes the 07:00 local cutoff", () => {
    expect(new Date(morningCutoffMs("2026-05-30", "+08:00")).toISOString()).toBe("2026-05-29T23:00:00.000Z");
  });
});

describe("date validation", () => {
  it("rejects impossible dates and timestamps", () => {
    expect(isValidDate("2026-02-30")).toBe(false);
    expect(isValidDate("30-05-2026")).toBe(false);
    expect(isValidDate("2026-05-30")).toBe(true);
    expect(isValidTimestamp("2026-05-30T25:00:00+08:00")).toBe(false);
    expect(isValidTimestamp("2026-05-30T01:00:00")).toBe(false); // no offset: ambiguous
    expect(isValidTimestamp("2026-05-30T01:00:00+08:00")).toBe(true);
  });
});
