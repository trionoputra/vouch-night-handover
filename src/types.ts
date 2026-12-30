export type Priority = "act" | "pending" | "fyi";
export type ItemState = "still_open" | "newly_resolved" | "new_tonight" | "resolved_earlier";
export type ObsStatus = "open" | "resolved" | "unknown";

/** One normalized piece of evidence: a structured event or a verbatim excerpt from the prose log. */
export interface Observation {
  id: string;
  kind: "event" | "prose";
  /** ISO timestamp for events; prose entries usually only know their shift. */
  at: string | null;
  /** The morning (YYYY-MM-DD) whose handover this belongs to, or null if we could not tell. */
  shiftMorning: string | null;
  room: string | null;
  category: string;
  status: ObsStatus;
  /** Original text, never rewritten. */
  text: string;
  /** English rendering for non-English prose, produced by the model. Not shown as evidence. */
  english?: string;
}

export interface HandoverItem {
  text: string;
  priority: Priority;
  state: ItemState;
  refs: string[];
  flags: string[];
}

export interface HandoverResponse {
  morningDate: string;
  hotel: { id: string; name: string };
  items: HandoverItem[];
  sources: Record<string, { text: string; kind: "event" | "prose"; at: string | null; shiftMorning: string | null }>;
  warnings: string[];
}
