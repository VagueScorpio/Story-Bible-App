import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Plus,
  User,
} from "lucide-react";
import type { CalendarDef, CategoryDef, Entry, LinkItem } from "../types";
import {
  compareEntryDates,
  computeProjectContinuity,
  formatEntryDate,
} from "../utils/continuity";

interface TimelineViewProps {
  entries: Entry[];
  links: LinkItem[];
  calendars: CalendarDef[];
  categories: CategoryDef[];
  onSelectEntry: (entryId: string) => void;
  onCreateEvent: () => void;
}

export const TimelineView: React.FC<TimelineViewProps> = ({
  entries,
  links,
  calendars,
  categories,
  onSelectEntry,
  onCreateEvent,
}) => {
  const [calendarFilter, setCalendarFilter] = useState<string>("all");
  const [includeNonEvents, setIncludeNonEvents] = useState<boolean>(false);
  const [warningsOnly, setWarningsOnly] = useState<boolean>(false);

  const continuity = useMemo(
    () => computeProjectContinuity(entries, links, calendars),
    [entries, links, calendars]
  );

  const warnings = useMemo(
    () => continuity.filter((c) => c.status !== "ok"),
    [continuity]
  );

  const continuityByEvent = useMemo(() => {
    const map = new Map<string, typeof continuity>();
    for (const rec of continuity) {
      const list = map.get(rec.eventId) ?? [];
      list.push(rec);
      map.set(rec.eventId, list);
    }
    return map;
  }, [continuity]);

  const timelineEntries = useMemo(() => {
    return entries
      .filter((e) => {
        const isEvent = e.category === "events";
        const hasDate =
          e.date != null &&
          (e.date.year != null || Boolean(e.date.display_text.trim()));
        if (!isEvent && !(includeNonEvents && hasDate)) return false;
        if (
          calendarFilter !== "all" &&
          (e.date?.calendar_id ?? "") !== calendarFilter
        ) {
          return false;
        }
        if (warningsOnly) {
          const recs = continuityByEvent.get(e.id) ?? [];
          return recs.some((r) => r.status !== "ok");
        }
        return true;
      })
      .sort(compareEntryDates);
  }, [entries, calendarFilter, includeNonEvents, warningsOnly, continuityByEvent]);

  const calNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of calendars) m.set(c.id, c.name);
    return m;
  }, [calendars]);

  const catMap = useMemo(() => {
    const m = new Map<string, CategoryDef>();
    for (const c of categories) m.set(c.id, c);
    return m;
  }, [categories]);

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Header & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <div>
            <h2 className="text-xl font-bold text-zinc-100 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-amber-400" />
              Timeline & Continuity Tracker
            </h2>
            <p className="text-xs text-zinc-400 mt-1">
              Chronological events with manual time-elapsed intervals and opt-in character age continuity checks.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={calendarFilter}
              onChange={(e) => setCalendarFilter(e.target.value)}
              className="text-xs px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200"
            >
              <option value="all">All Calendars</option>
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1.5 text-xs text-zinc-300 bg-zinc-900 border border-zinc-800 px-3 py-2 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={includeNonEvents}
                onChange={(e) => setIncludeNonEvents(e.target.checked)}
                className="rounded border-zinc-600 accent-indigo-500"
              />
              Include dated non-events
            </label>

            <label className="flex items-center gap-1.5 text-xs text-zinc-300 bg-zinc-900 border border-zinc-800 px-3 py-2 rounded-lg cursor-pointer">
              <input
                type="checkbox"
                checked={warningsOnly}
                onChange={(e) => setWarningsOnly(e.target.checked)}
                className="rounded border-zinc-600 accent-amber-500"
              />
              Warnings only ({warnings.length})
            </label>

            <button
              onClick={onCreateEvent}
              className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Plus className="w-4 h-4" /> New Event
            </button>
          </div>
        </div>

        {/* Continuity Summary Banner */}
        {warnings.length > 0 ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-amber-300 font-semibold text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {warnings.length} Soft Continuity Warning
              {warnings.length === 1 ? "" : "s"} Detected
            </div>
            <div className="space-y-1.5">
              {warnings.map((w, idx) => (
                <div
                  key={`${w.characterId}-${w.eventId}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs bg-zinc-950/60 border border-amber-500/20 rounded-lg px-3 py-2"
                >
                  <span className="text-amber-100">
                    <strong>{w.characterTitle}</strong> in{" "}
                    <strong>{w.eventTitle}</strong> (Year {w.eventYear},{" "}
                    {w.calendarName}): {w.warningMessage}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onSelectEntry(w.characterId)}
                      className="text-indigo-300 hover:underline flex items-center gap-1"
                    >
                      Character <ExternalLink className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onSelectEntry(w.eventId)}
                      className="text-amber-300 hover:underline flex items-center gap-1"
                    >
                      Event <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-800/40 bg-emerald-950/20 px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-300">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              No age continuity conflicts found across {continuity.length} tracked character–event link
              {continuity.length === 1 ? "" : "s"}.
            </span>
            <span className="text-zinc-500">
              Tip: Add numeric birth/death years to characters & link them to dated events on the same calendar.
            </span>
          </div>
        )}

        {/* Vertical Timeline */}
        {timelineEntries.length === 0 ? (
          <div className="text-center py-16 border border-dashed border-zinc-800 rounded-2xl">
            <Calendar className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
            <h3 className="text-sm font-semibold text-zinc-300">
              No timeline events to display
            </h3>
            <p className="text-xs text-zinc-500 mt-1 mb-4">
              Create an Event entry with structured or fuzzy dates and optional Manual Time Elapsed notes.
            </p>
            <button
              onClick={onCreateEvent}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Create First Event
            </button>
          </div>
        ) : (
          <div className="relative pl-6 border-l-2 border-zinc-800 space-y-5">
            {timelineEntries.map((ev) => {
              const formattedDate = formatEntryDate(ev, calendars) || "Undated";
              const calName = ev.date?.calendar_id
                ? calNameMap.get(ev.date.calendar_id)
                : null;
              const elapsed = ev.date?.time_elapsed?.trim();
              const recs = continuityByEvent.get(ev.id) ?? [];
              const cat = catMap.get(ev.category);

              return (
                <div key={ev.id} className="relative">
                  {/* Manual Time Elapsed Connector */}
                  {elapsed && (
                    <div className="mb-3 -ml-1">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-700 text-amber-300">
                        <Clock className="w-3 h-3" />
                        {elapsed}
                      </span>
                    </div>
                  )}

                  {/* Timeline Node Dot */}
                  <span
                    className="absolute -left-[31px] top-4 w-3.5 h-3.5 rounded-full border-2 border-zinc-950"
                    style={{ backgroundColor: cat?.color ?? "#f59e0b" }}
                  />

                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 hover:border-indigo-500/40 transition p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="text-xs font-semibold text-amber-300 bg-amber-950/60 border border-amber-700/40 px-2 py-0.5 rounded">
                            {formattedDate}
                          </span>
                          {calName && (
                            <span className="text-[11px] text-zinc-400">
                              {calName}
                            </span>
                          )}
                          {ev.date?.year != null && (
                            <span className="text-[11px] font-mono text-zinc-500">
                              (Year {ev.date.year})
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() => onSelectEntry(ev.id)}
                          className="text-base font-bold text-zinc-100 hover:text-indigo-300 transition text-left"
                        >
                          {ev.title}
                        </button>
                      </div>

                      <button
                        onClick={() => onSelectEntry(ev.id)}
                        className="text-xs px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 flex items-center gap-1"
                      >
                        Open <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    {ev.summary && (
                      <p className="text-sm text-zinc-300">{ev.summary}</p>
                    )}

                    {/* Character Ages & Continuity Chips */}
                    {recs.length > 0 && (
                      <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap gap-2">
                        {recs.map((rec) => (
                          <button
                            key={rec.characterId}
                            onClick={() => onSelectEntry(rec.characterId)}
                            title={rec.warningMessage ?? `Born Year ${rec.birthYear}`}
                            className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border transition ${
                              rec.status === "ok"
                                ? "bg-indigo-950/50 border-indigo-700/40 text-indigo-200 hover:bg-indigo-900/60"
                                : "bg-amber-950/60 border-amber-500/60 text-amber-200 hover:bg-amber-900/60"
                            }`}
                          >
                            {rec.status === "ok" ? (
                              <User className="w-3 h-3 text-indigo-400" />
                            ) : (
                              <AlertTriangle className="w-3 h-3 text-amber-400" />
                            )}
                            <span className="font-medium">{rec.characterTitle}</span>
                            <span className="opacity-80">
                              {rec.status === "before_birth"
                                ? `(${Math.abs(rec.age)} yrs before birth)`
                                : rec.status === "after_death"
                                ? `(Age ${rec.age} — after death)`
                                : `Age ${rec.age}`}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
