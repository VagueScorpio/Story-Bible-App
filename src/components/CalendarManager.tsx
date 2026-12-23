import React, { useEffect, useState } from "react";
import { Calendar, Clock, Globe, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import type { CalendarDef } from "../types";

function parseOptionalInt(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

interface CalendarManagerProps {
  calendars: CalendarDef[];
  onSaveCalendars: (calendars: CalendarDef[]) => Promise<void>;
}

export const CalendarManager: React.FC<CalendarManagerProps> = ({
  calendars,
  onSaveCalendars,
}) => {
  const [selectedId, setSelectedId] = useState<string>(calendars[0]?.id ?? "");
  const [drafts, setDrafts] = useState<CalendarDef[]>(calendars);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setDrafts(calendars);
    setSelectedId((prev) =>
      calendars.some((c) => c.id === prev) ? prev : calendars[0]?.id ?? ""
    );
  }, [calendars]);

  const selected = drafts.find((c) => c.id === selectedId) ?? drafts[0] ?? null;

  const updateSelected = (updater: (cal: CalendarDef) => CalendarDef) => {
    if (!selected) return;
    setDrafts((prev) => prev.map((c) => (c.id === selected.id ? updater(c) : c)));
    setSavedMsg(null);
    setErrorMsg(null);
  };

  const handleAddCalendar = () => {
    const id = `cal-${Date.now()}`;
    const next: CalendarDef = {
      id,
      name: "New Fictional Calendar",
      kind: "fictional",
      description: "Custom calendar with fictional eras, months, and time units.",
      eras: [
        {
          id: "era-1",
          name: "First Age",
          abbreviation: "FA",
          start_year: 1,
          end_year: null,
        },
      ],
      months: [
        { name: "Firstmoon", days: 30 },
        { name: "Secondmoon", days: 30 },
        { name: "Thirdmoon", days: 30 },
      ],
      time_units: [
        {
          name: "Bell",
          plural: "Bells",
          equivalent_text: "60 minutes",
          notes: "City watch chime interval",
        },
        {
          name: "Tenday",
          plural: "Tendays",
          equivalent_text: "10 days",
          notes: "Standard market cycle",
        },
      ],
    };
    setDrafts((prev) => [...prev, next]);
    setSelectedId(id);
    setSavedMsg(null);
    setErrorMsg(null);
  };

  const handleDeleteCalendar = (id: string) => {
    if (drafts.length <= 1) return;
    const remaining = drafts.filter((c) => c.id !== id);
    setDrafts(remaining);
    setSelectedId(remaining[0]?.id ?? "");
    setSavedMsg(null);
    setErrorMsg(null);
  };

  const handleSaveAll = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSaveCalendars(drafts);
      setSavedMsg("Calendars & custom time units saved to calendars.json");
    } catch (err) {
      setErrorMsg(`Failed to save calendars: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full overflow-hidden">
      {/* Left list of calendars */}
      <aside className="w-72 border-r border-zinc-800 bg-zinc-900/50 flex flex-col shrink-0">
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Calendars</h2>
            <p className="text-[11px] text-zinc-500">Real-world & fictional systems</p>
          </div>
          <button
            onClick={handleAddCalendar}
            className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition"
            title="New Fictional Calendar"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {drafts.map((cal) => {
            const active = selected?.id === cal.id;
            return (
              <button
                key={cal.id}
                onClick={() => setSelectedId(cal.id)}
                className={`w-full text-left p-3 rounded-xl border transition ${
                  active
                    ? "bg-indigo-950/50 border-indigo-500/60 text-zinc-100"
                    : "bg-zinc-950/40 border-zinc-800/80 text-zinc-300 hover:bg-zinc-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm truncate">{cal.name}</span>
                  {cal.kind === "gregorian" ? (
                    <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                </div>
                <div className="text-[11px] text-zinc-500 mt-1">
                  {cal.eras.length} era(s) · {cal.months.length} months ·{" "}
                  {cal.time_units.length} time unit(s)
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-3 border-t border-zinc-800">
          <button
            onClick={handleSaveAll}
            disabled={saving}
            className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? "Saving..." : "Save All Calendars"}
          </button>
          {savedMsg && (
            <p className="text-[11px] text-emerald-400 text-center mt-2">{savedMsg}</p>
          )}
          {errorMsg && (
            <p className="text-[11px] text-rose-400 text-center mt-2">{errorMsg}</p>
          )}
        </div>
      </aside>

      {/* Editor pane */}
      {selected ? (
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="flex items-start justify-between gap-4 border-b border-zinc-800 pb-5">
            <div className="flex-1 space-y-3 max-w-2xl">
              <div className="flex items-center gap-2">
                <Calendar className="w-5 h-5 text-indigo-400" />
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) =>
                    updateSelected((c) => ({ ...c, name: e.target.value }))
                  }
                  className="text-xl font-bold bg-transparent text-zinc-100 focus:outline-none border-b border-transparent focus:border-indigo-500 pb-0.5 w-full"
                />
              </div>
              <div className="flex items-center gap-3">
                <select
                  value={selected.kind}
                  onChange={(e) =>
                    updateSelected((c) => ({ ...c, kind: e.target.value }))
                  }
                  className="text-xs px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200"
                >
                  <option value="gregorian">Real-World (Gregorian / BCE–CE)</option>
                  <option value="fictional">Fictional Calendar</option>
                </select>
                <span className="text-xs text-zinc-500 font-mono">
                  ID: {selected.id}
                </span>
              </div>
              <textarea
                value={selected.description}
                onChange={(e) =>
                  updateSelected((c) => ({ ...c, description: e.target.value }))
                }
                rows={2}
                placeholder="Describe calendar epoch, leap rules, or world lore..."
                className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-200 focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            {selected.id !== "gregorian" && drafts.length > 1 && (
              <button
                onClick={() => handleDeleteCalendar(selected.id)}
                className="px-3 py-1.5 rounded-lg text-xs text-rose-400 hover:bg-rose-950/60 border border-rose-900/40 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Calendar
              </button>
            )}
          </div>

          {/* Eras */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">Eras / Ages</h3>
                <p className="text-xs text-zinc-500">
                  Define historical eras (e.g., BCE / CE, First Age, After Empire).
                </p>
              </div>
              <button
                onClick={() =>
                  updateSelected((c) => ({
                    ...c,
                    eras: [
                      ...c.eras,
                      {
                        id: `era-${Date.now()}`,
                        name: "New Era",
                        abbreviation: "NE",
                        start_year: null,
                        end_year: null,
                      },
                    ],
                  }))
                }
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Era
              </button>
            </div>

            <div className="space-y-2">
              {selected.eras.map((era, idx) => (
                <div
                  key={era.id + idx}
                  className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800"
                >
                  <input
                    value={era.name}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        eras: c.eras.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="Era name"
                    className="col-span-4 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <input
                    value={era.abbreviation}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        eras: c.eras.map((item, i) =>
                          i === idx
                            ? { ...item, abbreviation: e.target.value }
                            : item
                        ),
                      }))
                    }
                    placeholder="Abbr (e.g. AE)"
                    className="col-span-2 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <input
                    type="number"
                    value={era.start_year ?? ""}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        eras: c.eras.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                start_year: parseOptionalInt(e.target.value),
                              }
                            : item
                        ),
                      }))
                    }
                    placeholder="Start yr"
                    className="col-span-2 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <input
                    type="number"
                    value={era.end_year ?? ""}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        eras: c.eras.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                end_year: parseOptionalInt(e.target.value),
                              }
                            : item
                        ),
                      }))
                    }
                    placeholder="End yr"
                    className="col-span-3 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <button
                    onClick={() =>
                      updateSelected((c) => ({
                        ...c,
                        eras: c.eras.filter((_, i) => i !== idx),
                      }))
                    }
                    className="col-span-1 p-1.5 text-zinc-500 hover:text-rose-400 justify-self-end"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Months */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Months ({selected.months.length} ·{" "}
                  {selected.months.reduce((acc, m) => acc + (m.days || 0), 0)} days/year)
                </h3>
                <p className="text-xs text-zinc-500">
                  Customize month names and day lengths for this calendar.
                </p>
              </div>
              <button
                onClick={() =>
                  updateSelected((c) => ({
                    ...c,
                    months: [
                      ...c.months,
                      { name: `Month ${c.months.length + 1}`, days: 30 },
                    ],
                  }))
                }
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Month
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {selected.months.map((m, idx) => (
                <div
                  key={idx}
                  className="flex items-center gap-2 p-2 rounded-lg bg-zinc-900/70 border border-zinc-800"
                >
                  <span className="text-xs text-zinc-500 w-5 text-right font-mono">
                    {idx + 1}.
                  </span>
                  <input
                    value={m.name}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        months: c.months.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    className="flex-1 min-w-0 px-2 py-1 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <input
                    type="number"
                    min={1}
                    value={m.days}
                    onChange={(e) => {
                      const parsed = parseOptionalInt(e.target.value);
                      updateSelected((c) => ({
                        ...c,
                        months: c.months.map((item, i) =>
                          i === idx
                            ? { ...item, days: Math.max(1, parsed ?? 1) }
                            : item
                        ),
                      }));
                    }}
                    className="w-16 px-2 py-1 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100 text-right"
                  />
                  <span className="text-[11px] text-zinc-500">d</span>
                  <button
                    onClick={() =>
                      updateSelected((c) => ({
                        ...c,
                        months: c.months.filter((_, i) => i !== idx),
                      }))
                    }
                    className="p-1 text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Custom Time Units */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-amber-400" />
                  Custom Time Units
                </h3>
                <p className="text-xs text-zinc-500">
                  Define world-specific measures of time (e.g., Bells, Turns, Moons, Cycles).
                </p>
              </div>
              <button
                onClick={() =>
                  updateSelected((c) => ({
                    ...c,
                    time_units: [
                      ...c.time_units,
                      {
                        name: "Cycle",
                        plural: "Cycles",
                        equivalent_text: "",
                        notes: "",
                      },
                    ],
                  }))
                }
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Time Unit
              </button>
            </div>

            <div className="space-y-2">
              {selected.time_units.map((u, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800"
                >
                  <input
                    value={u.name}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        time_units: c.time_units.map((item, i) =>
                          i === idx ? { ...item, name: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="Unit (e.g. Bell)"
                    className="col-span-2 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <input
                    value={u.plural}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        time_units: c.time_units.map((item, i) =>
                          i === idx ? { ...item, plural: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="Plural (Bells)"
                    className="col-span-2 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <input
                    value={u.equivalent_text}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        time_units: c.time_units.map((item, i) =>
                          i === idx
                            ? { ...item, equivalent_text: e.target.value }
                            : item
                        ),
                      }))
                    }
                    placeholder="Equivalent (e.g. 60 mins)"
                    className="col-span-3 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <input
                    value={u.notes}
                    onChange={(e) =>
                      updateSelected((c) => ({
                        ...c,
                        time_units: c.time_units.map((item, i) =>
                          i === idx ? { ...item, notes: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder="Lore / usage notes"
                    className="col-span-4 px-2.5 py-1.5 text-sm rounded bg-zinc-950 border border-zinc-800 text-zinc-100"
                  />
                  <button
                    onClick={() =>
                      updateSelected((c) => ({
                        ...c,
                        time_units: c.time_units.filter((_, i) => i !== idx),
                      }))
                    }
                    className="col-span-1 p-1.5 text-zinc-500 hover:text-rose-400 justify-self-end"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
              {selected.time_units.length === 0 && (
                <p className="text-xs text-zinc-500 italic">
                  No custom time units defined for this calendar.
                </p>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center text-zinc-500">
          Select or create a calendar.
        </div>
      )}
    </div>
  );
};
