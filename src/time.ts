const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const OFFSET_RE = /^([+-])(\d{2}):(\d{2})$/;

function validYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= days;
}

export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  return !!m && validYmd(+m[1], +m[2], +m[3]);
}

export function isValidTimestamp(s: string): boolean {
  const m = TS_RE.exec(s);
  if (!m) return false;
  if (!validYmd(+m[1], +m[2], +m[3])) return false;
  if (+m[4] > 23 || +m[5] > 59 || (m[6] !== undefined && +m[6] > 59)) return false;
  return !Number.isNaN(Date.parse(s));
}

export function isValidOffset(s: string): boolean {
  const m = OFFSET_RE.exec(s);
  return !!m && +m[2] <= 14 && +m[3] < 60;
}

export function offsetMinutes(tz: string): number {
  const m = OFFSET_RE.exec(tz);
  if (!m) throw new Error(`bad timezone offset: ${tz}`);
  const mins = +m[2] * 60 + +m[3];
  return m[1] === "-" ? -mins : mins;
}

/** 07:00 local time on the given morning, as epoch ms. */
export function morningCutoffMs(morningDate: string, tz: string): number {
  const [y, mo, d] = morningDate.split("-").map(Number);
  return Date.UTC(y, mo - 1, d, 7, 0) - offsetMinutes(tz) * 60_000;
}

/**
 * Which morning handover a timestamp belongs to. Anything before 07:00 local goes to that
 * same morning; 07:00 and later goes to the next morning (it happened after the shift ended).
 */
export function shiftMorningOf(timestamp: string, tz: string): string {
  const local = new Date(Date.parse(timestamp) + offsetMinutes(tz) * 60_000);
  if (local.getUTCHours() >= 7) local.setUTCDate(local.getUTCDate() + 1);
  return local.toISOString().slice(0, 10);
}
