import { createHash } from "node:crypto";
import type { Logger } from "pino";
import type { Llm, ProseExtraction, Synthesis } from "./llm.js";
import type { HandoverRequest, HotelEvent } from "./schema.js";
import { isValidDate, morningCutoffMs, shiftMorningOf } from "./time.js";
import type { HandoverItem, HandoverResponse, ItemState, Observation, ObsStatus, Priority } from "./types.js";

export const EMPTY_FEED_WARNING = "No input received; verify the feed.";

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

function eventStatus(raw: string): ObsStatus {
  const s = raw.toLowerCase();
  if (s === "resolved" || s === "closed" || s === "done") return "resolved";
  if (s === "unresolved" || s === "pending" || s === "open") return "open";
  return "unknown";
}

export function normalizeEvents(events: HotelEvent[], tz: string, warnings: string[]): Observation[] {
  const seen = new Set<string>();
  const out: Observation[] = [];
  for (const e of events) {
    if (seen.has(e.id)) {
      warnings.push(`Duplicate event id ${e.id}; only the first one was used.`);
      continue;
    }
    seen.add(e.id);
    const status = eventStatus(e.status);
    if (status === "unknown") warnings.push(`Event ${e.id} has an unrecognised status "${e.status}"; treated as open until someone checks it.`);
    if (!norm(e.description)) warnings.push(`Event ${e.id} has no description.`);
    out.push({
      id: e.id,
      kind: "event",
      at: e.timestamp,
      shiftMorning: shiftMorningOf(e.timestamp, tz),
      room: e.room ?? null,
      category: e.type,
      status: status === "unknown" ? "open" : status,
      text: e.description,
    });
  }
  return out;
}

/**
 * Turn the model's prose extraction into observations, keeping only what we can find verbatim in the
 * log. Anything the model "quoted" that is not in the text is dropped and reported.
 */
export function verifyProse(extraction: ProseExtraction, proseText: string, morningDate: string, warnings: string[]): Observation[] {
  const haystack = norm(proseText);
  const out: Observation[] = [];
  const seenQuotes = new Set<string>();
  let undated = 0;
  for (const entry of extraction.entries) {
    const quote = norm(entry.quote);
    if (!quote || !haystack.includes(quote)) {
      warnings.push(`Dropped a prose entry that could not be matched word for word in the log: "${entry.quote.slice(0, 80)}"`);
      continue;
    }
    if (seenQuotes.has(quote)) continue;
    seenQuotes.add(quote);

    let shiftMorning: string | null = null;
    if (entry.shiftMorningDate && isValidDate(entry.shiftMorningDate) && entry.dateEvidence && haystack.includes(norm(entry.dateEvidence))) {
      const day = String(Number(entry.shiftMorningDate.slice(8, 10)));
      if (new RegExp(`\\b0?${day}\\b`).test(entry.dateEvidence)) shiftMorning = entry.shiftMorningDate;
    }
    if (!shiftMorning) {
      undated++;
      shiftMorning = morningDate;
    }
    out.push({
      id: `log-${shiftMorning}-${out.filter((o) => o.shiftMorning === shiftMorning).length + 1}`,
      kind: "prose",
      at: null,
      shiftMorning,
      room: entry.room,
      category: entry.category,
      status: entry.status,
      text: quote,
      english: entry.english,
    });
  }
  if (undated) {
    warnings.push(`${undated} prose entr${undated === 1 ? "y has" : "ies have"} no date in the log; assumed to be from the shift ending on ${morningDate}. Please confirm.`);
  }
  // Bulleted lines nobody picked up are a sign the extraction missed something.
  for (const line of proseText.split("\n")) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)?.[1];
    if (!bullet) continue;
    const b = norm(bullet);
    const covered = out.some((o) => o.text.includes(b.slice(0, 40)) || b.includes(o.text.slice(0, 40)));
    if (!covered) warnings.push(`Part of the prose log was not picked up and needs a manual read: "${b.slice(0, 100)}"`);
  }
  return out;
}

function latest(obs: Observation[]): Observation {
  return [...obs].sort((a, b) => {
    const s = (a.shiftMorning ?? "").localeCompare(b.shiftMorning ?? "");
    if (s !== 0) return s;
    return (a.at ? Date.parse(a.at) : 0) - (b.at ? Date.parse(b.at) : 0);
  })[obs.length - 1];
}

export function deriveState(refs: Observation[], resolved: boolean, morningDate: string): ItemState {
  const tonight = refs.filter((o) => o.shiftMorning === morningDate);
  const allTonight = tonight.length === refs.length;
  if (allTonight) return "new_tonight";
  if (resolved) return tonight.length > 0 ? "newly_resolved" : "resolved_earlier";
  return "still_open";
}

const PRIORITY_ORDER: Record<Priority, number> = { act: 0, pending: 1, fyi: 2 };
const STATE_ORDER: Record<ItemState, number> = { new_tonight: 0, still_open: 1, newly_resolved: 2, resolved_earlier: 3 };

/** Check every model item against the sources. Returns only items we can stand behind. */
export function verifyItems(synthesis: Synthesis, window: Map<string, Observation>, morningDate: string, warnings: string[]): HandoverItem[] {
  const items: HandoverItem[] = [];
  for (const raw of synthesis.items) {
    const unknown = raw.refs.filter((r) => !window.has(r));
    if (unknown.length) warnings.push(`Ignored unknown source ids from the model: ${unknown.join(", ")}.`);
    const refs = [...new Set(raw.refs.filter((r) => window.has(r)))];
    if (!refs.length) {
      warnings.push(`Dropped an item with no valid sources: "${raw.text.slice(0, 80)}"`);
      continue;
    }
    const refObs = refs.map((r) => window.get(r)!);
    const verified = raw.evidence.filter((e) => refs.includes(e.ref) && norm(window.get(e.ref)!.text).includes(norm(e.quote)) && norm(e.quote).length > 0);
    if (!verified.length) {
      warnings.push(`Dropped an item whose evidence could not be found in its sources: "${raw.text.slice(0, 80)}"`);
      continue;
    }
    const flags = raw.flags.map((f) => `${f.kind}: ${f.note}`);

    // Numbers are where invented facts do the most damage (amounts, rooms, times), so check them.
    const sourceText = refObs.map((o) => o.text).join(" ");
    const missing = (raw.text.match(/\d+(?:[.,]\d+)?/g) ?? []).filter((n) => !sourceText.includes(n));
    if (missing.length) {
      flags.push(`unverified: ${[...new Set(missing)].join(", ")} not found in the cited sources`);
      warnings.push(`An item mentions ${missing.join(", ")}, which is not in its sources. Check before acting: "${raw.text.slice(0, 80)}"`);
    }

    let resolved = raw.resolved;
    if (resolved && latest(refObs).status === "open") {
      resolved = false;
      flags.push("contradiction: marked handled, but the most recent source on this issue is still open");
    }
    items.push({ text: raw.text, priority: raw.priority, state: deriveState(refObs, resolved, morningDate), refs, flags });
  }
  return items;
}

/** Anything that must be in the handover but the model left out goes in verbatim, so nothing is silently lost. */
export function addUncovered(items: HandoverItem[], window: Map<string, Observation>, morningDate: string, warnings: string[]): HandoverItem[] {
  const covered = new Set(items.flatMap((i) => i.refs));
  const extra: HandoverItem[] = [];
  for (const o of window.values()) {
    const required = o.shiftMorning === morningDate || o.status !== "resolved";
    if (!required || covered.has(o.id)) continue;
    warnings.push(`Source ${o.id} was not summarised automatically and is listed as-is.`);
    extra.push({
      text: `Not summarised automatically, please read the source: ${o.text}`,
      priority: "pending",
      state: deriveState([o], o.status === "resolved", morningDate),
      refs: [o.id],
      flags: ["needs_review: left out by the summariser"],
    });
  }
  return [...items, ...extra];
}

const extractionCache = new Map<string, ProseExtraction>();

async function extractProseCached(llm: Llm, proseText: string): Promise<ProseExtraction> {
  const key = createHash("sha256").update(llm.model).update("\0").update(proseText).digest("hex");
  const hit = extractionCache.get(key);
  if (hit) return hit;
  const result = await llm.extractProse(proseText);
  if (extractionCache.size > 100) extractionCache.delete(extractionCache.keys().next().value!);
  extractionCache.set(key, result);
  return result;
}

export async function generateHandover(req: HandoverRequest, llm: Llm, log: Logger): Promise<HandoverResponse> {
  const { hotel, morningDate } = req;
  const warnings: string[] = [];
  const base = { morningDate, hotel: { id: hotel.id, name: hotel.name } };

  if (req.events.length === 0 && !req.proseText.trim()) {
    log.warn({ step: "input", reason: "empty_feed" }, "no events and no prose");
    return { ...base, items: [], sources: {}, warnings: [EMPTY_FEED_WARNING] };
  }

  const events = normalizeEvents(req.events, hotel.timezone, warnings);
  let prose: Observation[] = [];
  if (req.proseText.trim()) {
    const extraction = await extractProseCached(llm, req.proseText);
    prose = verifyProse(extraction, req.proseText, morningDate, warnings);
    log.info({ step: "extract_prose", entries: extraction.entries.length, kept: prose.length }, "prose extracted");
  }

  const cutoff = morningCutoffMs(morningDate, hotel.timezone);
  const all = [...events, ...prose];
  const later = all.filter((o) => (o.at ? Date.parse(o.at) >= cutoff : (o.shiftMorning ?? "") > morningDate));
  const window = new Map(all.filter((o) => !later.includes(o)).map((o) => [o.id, o]));
  log.info({ step: "window", events: events.length, prose: prose.length, inWindow: window.size, excludedLater: later.length }, "applied 07:00 cutoff");

  const tonightCount = [...window.values()].filter((o) => o.shiftMorning === morningDate).length;
  if (tonightCount === 0) warnings.push(`Nothing was logged for the shift ending 07:00 on ${morningDate}. Check that the feed for that night is complete.`);
  if (window.size === 0) return { ...base, items: [], sources: {}, warnings };

  const observations = [...window.values()]
    .sort((a, b) => (a.shiftMorning ?? "").localeCompare(b.shiftMorning ?? "") || (a.at ?? "").localeCompare(b.at ?? ""))
    .map((o) => ({
      id: o.id,
      shift: o.shiftMorning === morningDate ? ("tonight" as const) : ("earlier" as const),
      at: o.at,
      room: o.room,
      category: o.category,
      status: o.status,
      text: o.text,
      ...(o.english && o.english !== o.text ? { english: o.english } : {}),
    }));

  const synthesis = await llm.synthesize({ hotelName: hotel.name, morningDate, observations });
  const before = warnings.length;
  let items = verifyItems(synthesis, window, morningDate, warnings);
  items = addUncovered(items, window, morningDate, warnings);
  items.sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || STATE_ORDER[a.state] - STATE_ORDER[b.state]);
  log.info(
    { step: "verify", modelItems: synthesis.items.length, items: items.length, verificationWarnings: warnings.slice(before) },
    "handover verified",
  );

  const sources: HandoverResponse["sources"] = {};
  for (const id of new Set(items.flatMap((i) => i.refs))) {
    const o = window.get(id)!;
    sources[id] = { text: o.text, kind: o.kind, at: o.at, shiftMorning: o.shiftMorning };
  }
  return { ...base, items, sources, warnings };
}
