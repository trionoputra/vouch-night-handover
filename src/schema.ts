import { z } from "zod";
import { isValidDate, isValidOffset, isValidTimestamp } from "./time.js";

const nullableString = z.string().nullable().optional();

export const EventSchema = z
  .object({
    id: z.string().min(1),
    timestamp: z.string().refine(isValidTimestamp, "must be an ISO-8601 timestamp with an offset, e.g. 2026-05-30T01:30:00+08:00"),
    type: z.string().min(1),
    room: nullableString,
    guest: nullableString,
    description: z.string(),
    status: z.string().min(1),
  })
  .passthrough();

export const HandoverRequestSchema = z.object({
  hotel: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    timezone: z.string().refine(isValidOffset, "must be a UTC offset like +08:00"),
  }).passthrough(),
  events: z.array(EventSchema),
  proseText: z.string(),
  morningDate: z.string().refine(isValidDate, "must be a real date in YYYY-MM-DD format"),
});

export type HandoverRequest = z.infer<typeof HandoverRequestSchema>;
export type HotelEvent = z.infer<typeof EventSchema>;
