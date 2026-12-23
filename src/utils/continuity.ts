import type { CalendarDef, ContinuityRecord, Entry, LinkItem } from "../types";

export function parseOptionalInt(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

export function formatEntryDate(entry: Entry, calendars: CalendarDef[]): string {
  const date = entry.date;
  if (!date) return "";
  if (date.display_text && date.display_text.trim()) {
    return date.display_text.trim();
  }
  const cal = date.calendar_id
    ? calendars.find((c) => c.id === date.calendar_id)
    : undefined;

  const parts: string[] = [];
  if (date.month != null && date.month >= 1) {
    const mDef = cal?.months[date.month - 1];
    const mName = mDef ? mDef.name : `Month ${date.month}`;
    parts.push(date.day != null ? `${mName} ${date.day}` : mName);
  }
  if (date.year != null) {
    if (date.era_id && cal) {
      const era = cal.eras.find((e) => e.id === date.era_id);
      if (era) {
        parts.push(`${Math.abs(date.year)} ${era.abbreviation}`);
      } else {
        parts.push(`Year ${date.year}`);
      }
    } else if (cal?.kind === "gregorian") {
      parts.push(
        date.year < 0 ? `${Math.abs(date.year)} BCE` : `${date.year} CE`
      );
    } else {
      parts.push(`Year ${date.year}`);
    }
  }
  return parts.join(", ");
}

export function compareEntryDates(a: Entry, b: Entry): number {
  const da = a.date;
  const db = b.date;
  const ya = da?.year ?? Number.MAX_SAFE_INTEGER;
  const yb = db?.year ?? Number.MAX_SAFE_INTEGER;
  if (ya !== yb) return ya - yb;

  const ma = da?.month ?? 0;
  const mb = db?.month ?? 0;
  if (ma !== mb) return ma - mb;

  const dayA = da?.day ?? 0;
  const dayB = db?.day ?? 0;
  if (dayA !== dayB) return dayA - dayB;

  return a.title.localeCompare(b.title);
}

/**
 * Opt-In Age & Continuity Tracker:
 * Whenever a character with numeric birth_year (and optional death_year) is linked
 * to an event with a numeric year on the same calendar, compute their age at the event
 * and emit soft continuity warnings if they appear before birth or after death.
 */
export function computeProjectContinuity(
  entries: Entry[],
  links: LinkItem[],
  calendars: CalendarDef[]
): ContinuityRecord[] {
  const entryMap = new Map<string, Entry>();
  for (const e of entries) entryMap.set(e.id, e);

  const calMap = new Map<string, string>();
  for (const c of calendars) calMap.set(c.id, c.name);

  const seenPairs = new Set<string>();
  const records: ContinuityRecord[] = [];

  const checkPair = (charEntry: Entry, eventEntry: Entry) => {
    const life = charEntry.lifespan;
    const evDate = eventEntry.date;
    if (!life || !evDate) return;
    if (life.birth_year == null || evDate.year == null) return;
    if (!life.calendar_id || !evDate.calendar_id) return;
    if (life.calendar_id !== evDate.calendar_id) return;

    const pairKey = `${charEntry.id}::${eventEntry.id}`;
    if (seenPairs.has(pairKey)) return;
    seenPairs.add(pairKey);

    const birthYear = life.birth_year;
    const deathYear = life.death_year ?? null;
    const eventYear = evDate.year;
    const age = eventYear - birthYear;

    let status: ContinuityRecord["status"] = "ok";
    let warningMessage: string | null = null;

    if (eventYear < birthYear) {
      status = "before_birth";
      warningMessage = `${charEntry.title} appears ${birthYear - eventYear} year(s) before birth (born Year ${birthYear}).`;
    } else if (deathYear != null && eventYear > deathYear) {
      status = "after_death";
      warningMessage = `${charEntry.title} appears ${eventYear - deathYear} year(s) after death (died Year ${deathYear}).`;
    }

    records.push({
      characterId: charEntry.id,
      characterTitle: charEntry.title,
      eventId: eventEntry.id,
      eventTitle: eventEntry.title,
      calendarId: evDate.calendar_id,
      calendarName: calMap.get(evDate.calendar_id) ?? evDate.calendar_id,
      eventYear,
      birthYear,
      deathYear,
      age,
      status,
      warningMessage,
    });
  };

  for (const link of links) {
    const src = entryMap.get(link.source_id);
    const dst = entryMap.get(link.target_id);
    if (!src || !dst) continue;

    checkPair(src, dst);
    checkPair(dst, src);
  }

  records.sort((a, b) => a.eventYear - b.eventYear || a.characterTitle.localeCompare(b.characterTitle));
  return records;
}
