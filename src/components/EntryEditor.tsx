import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  Calendar,
  Check,
  Clock,
  Eye,
  Film,
  Image as ImageIcon,
  Link2,
  Music,
  PenLine,
  Plus,
  Save,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { api } from "../api";
import type {
  CalendarDef,
  CategoryDef,
  CharacterTier,
  Entry,
  LinkItem,
  MediaAttachment,
} from "../types";
import { computeProjectContinuity, formatEntryDate } from "../utils/continuity";
import { renderMarkdownToHtml } from "../utils/markdown";

const LINK_PRESETS = [
  { forward: "Mentor of", reverse: "Student of" },
  { forward: "Ally of", reverse: "Ally of" },
  { forward: "Rival of", reverse: "Rival of" },
  { forward: "Parent of", reverse: "Child of" },
  { forward: "Participated in", reverse: "Involved" },
  { forward: "Located in", reverse: "Contains" },
  { forward: "Member of", reverse: "Includes" },
  { forward: "Owns", reverse: "Owned by" },
  { forward: "Caused", reverse: "Caused by" },
];

const TIERS: CharacterTier[] = ["Main", "Secondary", "Peripheral"];

function parseOptionalInt(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

type TiffPreviewState =
  | { status: "loading" }
  | { status: "ok"; src: string }
  | { status: "error"; message: string };

interface EntryEditorProps {
  projectPath: string;
  entry: Entry;
  allEntries: Entry[];
  categories: CategoryDef[];
  calendars: CalendarDef[];
  links: LinkItem[];
  onSaveEntry: (entry: Entry) => Promise<Entry>;
  onDeleteEntry: (entryId: string) => Promise<void>;
  onSaveLinks: (links: LinkItem[]) => Promise<void>;
  onNavigateEntry: (entryId: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}

export const EntryEditor: React.FC<EntryEditorProps> = ({
  projectPath,
  entry,
  allEntries,
  categories,
  calendars,
  links,
  onSaveEntry,
  onDeleteEntry,
  onSaveLinks,
  onNavigateEntry,
  onDirtyChange,
}) => {
  const [draft, setDraft] = useState<Entry>(entry);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [linking, setLinking] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<"write" | "split" | "preview">("split");
  const [tagInput, setTagInput] = useState("");

  // Optional panels for non-character / non-event entries
  const [showCharacterPanel, setShowCharacterPanel] = useState(
    entry.category === "characters" ||
      entry.character_tier != null ||
      entry.lifespan != null
  );
  const [showDatePanel, setShowDatePanel] = useState(
    entry.category === "events" || entry.date != null
  );

  // TIFF decoded data URLs cache (cleared on project change)
  const [tiffPreviews, setTiffPreviews] = useState<Record<string, TiffPreviewState>>({});
  const [lightboxSrc, setLightboxSrc] = useState<{ src: string; caption: string } | null>(null);

  // New bidirectional link state
  const [targetId, setTargetId] = useState("");
  const [forwardLabel, setForwardLabel] = useState("Related to");
  const [reverseLabel, setReverseLabel] = useState("Related to");
  const [linkNotes, setLinkNotes] = useState("");

  useEffect(() => {
    setTiffPreviews({});
  }, [projectPath]);

  useEffect(() => {
    setDraft(entry);
    setDirty(false);
    onDirtyChange(false);
    setSaveNotice(null);
    setEditorError(null);
    setShowCharacterPanel(
      entry.category === "characters" ||
        entry.character_tier != null ||
        entry.lifespan != null
    );
    setShowDatePanel(entry.category === "events" || entry.date != null);
  }, [entry.id]);

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  // Decode TIFF attachments on the fly via Rust image crate
  useEffect(() => {
    let cancelled = false;
    const tiffs = draft.attachments.filter(
      (a) => a.media_type === "tiff" && !tiffPreviews[`${projectPath}::${a.path}`]
    );
    for (const att of tiffs) {
      const cacheKey = `${projectPath}::${att.path}`;
      setTiffPreviews((prev) =>
        prev[cacheKey] ? prev : { ...prev, [cacheKey]: { status: "loading" } }
      );
      api
        .decodeTiffPreview(att.path, 960)
        .then((dataUrl) => {
          if (!cancelled) {
            setTiffPreviews((prev) => ({
              ...prev,
              [cacheKey]: { status: "ok", src: dataUrl },
            }));
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setTiffPreviews((prev) => ({
              ...prev,
              [cacheKey]: { status: "error", message: String(err) },
            }));
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [draft.attachments, projectPath]);

  const updateDraft = (updater: (prev: Entry) => Entry) => {
    setDraft((prev) => updater(prev));
    setDirty(true);
    setSaveNotice(null);
    setEditorError(null);
  };

  const handleSave = async () => {
    setSaving(true);
    setEditorError(null);
    try {
      const saved = await onSaveEntry(draft);
      setDraft(saved);
      setDirty(false);
      setSaveNotice("Saved");
    } catch (err) {
      setEditorError(`Failed to save entry: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  // Keyboard Ctrl+S save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !saving) {
          void handleSave();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dirty, saving, draft]);

  const entryMap = useMemo(() => {
    const m = new Map<string, Entry>();
    for (const e of allEntries) m.set(e.id, e);
    return m;
  }, [allEntries]);

  const catMap = useMemo(() => {
    const m = new Map<string, CategoryDef>();
    for (const c of categories) m.set(c.id, c);
    return m;
  }, [categories]);

  const outgoingLinks = useMemo(
    () => links.filter((l) => l.source_id === draft.id),
    [links, draft.id]
  );

  const incomingLinks = useMemo(
    () => links.filter((l) => l.target_id === draft.id),
    [links, draft.id]
  );

  const linkableEntries = useMemo(
    () =>
      allEntries
        .filter((e) => e.id !== draft.id)
        .sort((a, b) => a.title.localeCompare(b.title)),
    [allEntries, draft.id]
  );

  const entryContinuity = useMemo(() => {
    const updatedList = allEntries.map((e) => (e.id === draft.id ? draft : e));
    const all = computeProjectContinuity(updatedList, links, calendars);
    return all.filter(
      (r) => r.characterId === draft.id || r.eventId === draft.id
    );
  }, [allEntries, draft, links, calendars]);

  const selectedCalendar = useMemo(() => {
    const cid = draft.date?.calendar_id;
    return calendars.find((c) => c.id === cid) ?? calendars[0] ?? null;
  }, [calendars, draft.date?.calendar_id]);

  const handleAddTag = () => {
    const pieces = tagInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (pieces.length === 0) return;
    updateDraft((prev) => ({
      ...prev,
      tags: Array.from(new Set([...prev.tags, ...pieces])),
    }));
    setTagInput("");
  };

  const handleAttachMedia = async () => {
    setEditorError(null);
    try {
      const files = await api.pickMediaFiles();
      if (files.length === 0) return;
      const imported: MediaAttachment[] = [];
      const failed: string[] = [];
      for (const f of files) {
        try {
          const att = await api.importMediaAsset(f);
          imported.push(att);
        } catch (err) {
          failed.push(`${f}: ${String(err)}`);
        }
      }
      if (failed.length > 0) {
        setEditorError(`Some media failed to import: ${failed.join("; ")}`);
      }
      if (imported.length > 0) {
        const next = {
          ...draft,
          attachments: [...draft.attachments, ...imported],
        };
        setDraft(next);
        const saved = await onSaveEntry(next);
        setDraft(saved);
        setDirty(false);
        setSaveNotice("Media attached & saved");
      }
    } catch (err) {
      setEditorError(`Failed to attach media: ${String(err)}`);
    }
  };

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || linking) return;
    setLinking(true);
    setEditorError(null);
    try {
      const nextLink: LinkItem = {
        id: `lnk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source_id: draft.id,
        target_id: targetId,
        forward_label: forwardLabel.trim() || "Related to",
        reverse_label: reverseLabel.trim() || "Related to",
        notes: linkNotes.trim(),
      };
      await onSaveLinks([...links, nextLink]);
      setTargetId("");
      setLinkNotes("");
    } catch (err) {
      setEditorError(`Failed to add link: ${String(err)}`);
    } finally {
      setLinking(false);
    }
  };

  const handleRemoveLink = async (linkId: string) => {
    setEditorError(null);
    try {
      await onSaveLinks(links.filter((l) => l.id !== linkId));
    } catch (err) {
      setEditorError(`Failed to remove link: ${String(err)}`);
    }
  };

  const handleDeleteCurrentEntry = async () => {
    const confirmed = await api.confirmDialog(
      `Delete "${draft.title}"? This removes the Markdown file and its links.`,
      "Delete Entry"
    );
    if (!confirmed) return;
    setEditorError(null);
    try {
      setDirty(false);
      await onDeleteEntry(draft.id);
    } catch (err) {
      setEditorError(`Failed to delete entry: ${String(err)}`);
    }
  };

  const insertMarkdownSnippet = (snippet: string) => {
    updateDraft((prev) => ({
      ...prev,
      body: prev.body ? `${prev.body}\n${snippet}` : snippet,
    }));
  };

  const ensureDate = () =>
    draft.date ?? {
      calendar_id: calendars[0]?.id ?? "gregorian",
      era_id: null,
      year: null,
      month: null,
      day: null,
      display_text: "",
      time_elapsed: "",
    };

  const ensureLifespan = () =>
    draft.lifespan ?? {
      calendar_id: calendars[0]?.id ?? "gregorian",
      birth_year: null,
      death_year: null,
      birth_display: "",
      death_display: "",
    };

  const previewHtml = useMemo(
    () => renderMarkdownToHtml(draft.body),
    [draft.body]
  );

  return (
    <div className="flex flex-col h-full overflow-hidden bg-zinc-950">
      {/* Sticky Top Editor Header */}
      <div className="px-6 py-3.5 border-b border-zinc-800 bg-zinc-900/70 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 flex-1 min-w-[240px]">
          <input
            type="text"
            value={draft.title}
            onChange={(e) => updateDraft((p) => ({ ...p, title: e.target.value }))}
            placeholder="Entry Title..."
            className="text-lg font-bold bg-transparent text-zinc-100 placeholder-zinc-500 focus:outline-none border-b border-transparent focus:border-indigo-500 flex-1 min-w-0"
          />
          <select
            value={draft.category}
            onChange={(e) => {
              const nextCat = e.target.value;
              updateDraft((p) => ({ ...p, category: nextCat }));
              if (nextCat === "characters") setShowCharacterPanel(true);
              if (nextCat === "events") setShowDatePanel(true);
            }}
            className="text-xs px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            {!catMap.has(draft.category) && (
              <option value={draft.category}>{draft.category}</option>
            )}
          </select>
        </div>

        <div className="flex items-center gap-2">
          {saveNotice && !dirty && (
            <span className="text-xs text-emerald-400 flex items-center gap-1 mr-1">
              <Check className="w-3.5 h-3.5" /> {saveNotice}
            </span>
          )}
          {dirty && (
            <span className="text-xs text-amber-400 mr-1">Unsaved changes</span>
          )}
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              dirty
                ? "bg-indigo-600 hover:bg-indigo-500 text-white"
                : "bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? "Saving..." : "Save"}
          </button>
          <button
            onClick={() => void handleDeleteCurrentEntry()}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/40 transition"
            title="Delete Entry"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {editorError && (
        <div className="mx-6 mt-3 px-4 py-2 rounded-lg bg-rose-950/70 border border-rose-800/70 text-rose-200 text-xs flex items-center justify-between gap-2 shrink-0">
          <span>{editorError}</span>
          <button
            onClick={() => setEditorError(null)}
            className="text-rose-300 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Scrollable Editor Content */}
      <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
        {/* Summary & Tags */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
              Short Summary
            </label>
            <input
              type="text"
              value={draft.summary}
              onChange={(e) =>
                updateDraft((p) => ({ ...p, summary: e.target.value }))
              }
              placeholder="One-line elevator summary for lists, timelines, and exports..."
              className="w-full px-3 py-2 text-sm rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div className="lg:col-span-5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
              Tags
            </label>
            <div className="flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 min-h-[38px]">
              {draft.tags.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-indigo-950/70 text-indigo-300 border border-indigo-800/50"
                >
                  <Tag className="w-2.5 h-2.5" />
                  {t}
                  <button
                    onClick={() =>
                      updateDraft((p) => ({
                        ...p,
                        tags: p.tags.filter((x) => x !== t),
                      }))
                    }
                    className="hover:text-rose-300"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                onBlur={handleAddTag}
                placeholder="Add tag..."
                className="flex-1 min-w-[80px] bg-transparent text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Optional Metadata Toggles for Non-Character / Non-Event Entries */}
        <div className="flex flex-wrap items-center gap-2">
          {!showCharacterPanel && (
            <button
              onClick={() => setShowCharacterPanel(true)}
              className="text-xs px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-indigo-300 hover:border-indigo-500/40 flex items-center gap-1.5"
            >
              <User className="w-3.5 h-3.5" /> + Add Character Tier & Lifespan
            </button>
          )}
          {!showDatePanel && (
            <button
              onClick={() => setShowDatePanel(true)}
              className="text-xs px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-amber-300 hover:border-amber-500/40 flex items-center gap-1.5"
            >
              <Calendar className="w-3.5 h-3.5" /> + Add Date & Time Elapsed
            </button>
          )}
        </div>

        {/* Character Tier & Opt-In Lifespan Panel */}
        {showCharacterPanel && (
          <section className="rounded-xl border border-indigo-900/40 bg-indigo-950/15 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" /> Character Tier & Opt-In Lifespan (Age Continuity)
              </h3>
              <div className="flex items-center gap-1.5">
                {TIERS.map((tier) => {
                  const active = draft.character_tier === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          character_tier: active ? null : tier,
                        }))
                      }
                      className={`px-3 py-1 rounded-lg text-xs font-semibold border transition ${
                        active
                          ? tier === "Main"
                            ? "bg-indigo-600 border-indigo-400 text-white"
                            : tier === "Secondary"
                            ? "bg-sky-700 border-sky-400 text-white"
                            : "bg-zinc-700 border-zinc-500 text-white"
                          : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {tier}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Lifespan Calendar
                </label>
                <select
                  value={draft.lifespan?.calendar_id ?? calendars[0]?.id ?? "gregorian"}
                  onChange={(e) => {
                    const base = ensureLifespan();
                    updateDraft((p) => ({
                      ...p,
                      lifespan: { ...base, calendar_id: e.target.value },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200"
                >
                  {calendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Birth Year (numeric)
                </label>
                <input
                  type="number"
                  value={draft.lifespan?.birth_year ?? ""}
                  onChange={(e) => {
                    const base = ensureLifespan();
                    updateDraft((p) => ({
                      ...p,
                      lifespan: {
                        ...base,
                        birth_year: parseOptionalInt(e.target.value),
                      },
                    }));
                  }}
                  placeholder="e.g. 274 or -44"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Death Year (optional)
                </label>
                <input
                  type="number"
                  value={draft.lifespan?.death_year ?? ""}
                  onChange={(e) => {
                    const base = ensureLifespan();
                    updateDraft((p) => ({
                      ...p,
                      lifespan: {
                        ...base,
                        death_year: parseOptionalInt(e.target.value),
                      },
                    }));
                  }}
                  placeholder="Leave blank if alive"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Birth Display Label
                </label>
                <input
                  type="text"
                  value={draft.lifespan?.birth_display ?? ""}
                  onChange={(e) => {
                    const base = ensureLifespan();
                    updateDraft((p) => ({
                      ...p,
                      lifespan: { ...base, birth_display: e.target.value },
                    }));
                  }}
                  placeholder="e.g. Spring 274 AE"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Death Display Label
                </label>
                <input
                  type="text"
                  value={draft.lifespan?.death_display ?? ""}
                  onChange={(e) => {
                    const base = ensureLifespan();
                    updateDraft((p) => ({
                      ...p,
                      lifespan: { ...base, death_display: e.target.value },
                    }));
                  }}
                  placeholder="Optional"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>
            </div>
          </section>
        )}

        {/* Event Date & Manual Time Elapsed Panel */}
        {showDatePanel && (
          <section className="rounded-xl border border-amber-900/40 bg-amber-950/15 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" /> Date, Calendar & Manual Time Elapsed
              </h3>
              <span className="text-[11px] text-zinc-400">
                Preview: <strong className="text-amber-200">{formatEntryDate(draft, calendars) || "Undated"}</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[11px] text-zinc-400 mb-1">Calendar</label>
                <select
                  value={draft.date?.calendar_id ?? calendars[0]?.id ?? "gregorian"}
                  onChange={(e) => {
                    const base = ensureDate();
                    updateDraft((p) => ({
                      ...p,
                      date: { ...base, calendar_id: e.target.value, era_id: null },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200"
                >
                  {calendars.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Era</label>
                <select
                  value={draft.date?.era_id ?? ""}
                  onChange={(e) => {
                    const base = ensureDate();
                    updateDraft((p) => ({
                      ...p,
                      date: { ...base, era_id: e.target.value || null },
                    }));
                  }}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200"
                >
                  <option value="">Auto / None</option>
                  {(selectedCalendar?.eras ?? []).map((era) => (
                    <option key={era.id} value={era.id}>
                      {era.abbreviation} ({era.name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Year (numeric)</label>
                <input
                  type="number"
                  value={draft.date?.year ?? ""}
                  onChange={(e) => {
                    const base = ensureDate();
                    updateDraft((p) => ({
                      ...p,
                      date: {
                        ...base,
                        year: parseOptionalInt(e.target.value),
                      },
                    }));
                  }}
                  placeholder="e.g. 302 or -44"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Month #</label>
                <input
                  type="number"
                  min={1}
                  max={selectedCalendar?.months.length || 99}
                  value={draft.date?.month ?? ""}
                  onChange={(e) => {
                    const base = ensureDate();
                    updateDraft((p) => ({
                      ...p,
                      date: {
                        ...base,
                        month: parseOptionalInt(e.target.value),
                      },
                    }));
                  }}
                  placeholder="1-12"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">Day #</label>
                <input
                  type="number"
                  min={1}
                  value={draft.date?.day ?? ""}
                  onChange={(e) => {
                    const base = ensureDate();
                    updateDraft((p) => ({
                      ...p,
                      date: {
                        ...base,
                        day: parseOptionalInt(e.target.value),
                      },
                    }));
                  }}
                  placeholder="1-31"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  Fuzzy / Custom Display Date (optional override)
                </label>
                <input
                  type="text"
                  value={draft.date?.display_text ?? ""}
                  onChange={(e) => {
                    const base = ensureDate();
                    updateDraft((p) => ({
                      ...p,
                      date: { ...base, display_text: e.target.value },
                    }));
                  }}
                  placeholder='e.g. "Late Autumn, 302 AE" or "Circa 44 BCE"'
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-amber-300 font-medium mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" /> Manual Time Elapsed (since previous event)
                </label>
                <input
                  type="text"
                  value={draft.date?.time_elapsed ?? ""}
                  onChange={(e) => {
                    const base = ensureDate();
                    updateDraft((p) => ({
                      ...p,
                      date: { ...base, time_elapsed: e.target.value },
                    }));
                  }}
                  placeholder='e.g. "3 days later", "Two winters after the siege"'
                  className="w-full px-3 py-1.5 text-xs rounded-lg bg-zinc-950 border border-amber-800/60 text-amber-100 placeholder-zinc-500 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>
          </section>
        )}

        {/* Inline Continuity & Age Card */}
        {entryContinuity.length > 0 && (
          <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              Age & Continuity Tracker ({entryContinuity.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {entryContinuity.map((rec) => {
                const isThisChar = rec.characterId === draft.id;
                const otherId = isThisChar ? rec.eventId : rec.characterId;
                const otherTitle = isThisChar ? rec.eventTitle : rec.characterTitle;
                return (
                  <div
                    key={`${rec.characterId}-${rec.eventId}`}
                    className={`p-2.5 rounded-lg border text-xs flex items-start justify-between gap-2 ${
                      rec.status === "ok"
                        ? "bg-zinc-950/70 border-zinc-800 text-zinc-200"
                        : "bg-amber-950/40 border-amber-600/50 text-amber-100"
                    }`}
                  >
                    <div>
                      <button
                        onClick={() => onNavigateEntry(otherId)}
                        className="font-semibold hover:text-indigo-300 underline-offset-2 hover:underline"
                      >
                        {otherTitle}
                      </button>
                      <span className="text-zinc-400 ml-1.5">
                        (Year {rec.eventYear}, {rec.calendarName})
                      </span>
                      <div className="mt-1">
                        {rec.status === "ok" ? (
                          <span className="text-indigo-300 font-medium">
                            Age: {rec.age} years old
                          </span>
                        ) : (
                          <span className="text-amber-300 flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            {rec.warningMessage}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Markdown Editor */}
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 overflow-hidden">
          <div className="px-3.5 py-2 border-b border-zinc-800 bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => insertMarkdownSnippet("## Section Heading")}
                className="px-2 py-1 text-[11px] rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 font-semibold"
              >
                H2
              </button>
              <button
                type="button"
                onClick={() => insertMarkdownSnippet("**Bold text**")}
                className="px-2 py-1 text-[11px] rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 font-bold"
              >
                B
              </button>
              <button
                type="button"
                onClick={() => insertMarkdownSnippet("*Italic text*")}
                className="px-2 py-1 text-[11px] rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 italic"
              >
                I
              </button>
              <button
                type="button"
                onClick={() => insertMarkdownSnippet("- List item")}
                className="px-2 py-1 text-[11px] rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
              >
                • List
              </button>
              <button
                type="button"
                onClick={() => insertMarkdownSnippet("> Blockquote")}
                className="px-2 py-1 text-[11px] rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
              >
                Quote
              </button>
            </div>

            <div className="flex items-center bg-zinc-950 rounded-lg p-0.5 border border-zinc-800">
              {(["write", "split", "preview"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setEditorMode(mode)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize flex items-center gap-1 transition ${
                    editorMode === mode
                      ? "bg-indigo-600 text-white"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {mode === "write" && <PenLine className="w-3 h-3" />}
                  {mode === "preview" && <Eye className="w-3 h-3" />}
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`grid ${
              editorMode === "split"
                ? "grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-zinc-800"
                : "grid-cols-1"
            }`}
          >
            {editorMode !== "preview" && (
              <textarea
                value={draft.body}
                onChange={(e) => updateDraft((p) => ({ ...p, body: e.target.value }))}
                rows={12}
                placeholder="Write detailed lore, character arcs, scene notes, or dialogue in Markdown..."
                className="w-full p-4 bg-zinc-950/60 text-sm text-zinc-200 font-mono leading-relaxed focus:outline-none resize-y min-h-[260px]"
              />
            )}
            {editorMode !== "write" && (
              <div
                className="p-4 bg-zinc-950/30 markdown-preview overflow-y-auto max-h-[420px] min-h-[260px] text-sm"
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            )}
          </div>
        </section>

        {/* Flexible Key-Value Custom Fields */}
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Custom Fields ({draft.custom_fields.length})
            </h3>
            <button
              type="button"
              onClick={() =>
                updateDraft((p) => ({
                  ...p,
                  custom_fields: [...p.custom_fields, { key: "", value: "" }],
                }))
              }
              className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add Field
            </button>
          </div>

          <div className="space-y-2">
            {draft.custom_fields.map((cf, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  value={cf.key}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      custom_fields: p.custom_fields.map((item, i) =>
                        i === idx ? { ...item, key: e.target.value } : item
                      ),
                    }))
                  }
                  placeholder="Field name"
                  className="col-span-4 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-zinc-950 border border-zinc-800 text-indigo-200 focus:outline-none focus:border-indigo-500"
                />
                <input
                  value={cf.value}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      custom_fields: p.custom_fields.map((item, i) =>
                        i === idx ? { ...item, value: e.target.value } : item
                      ),
                    }))
                  }
                  placeholder="Value..."
                  className="col-span-7 px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((p) => ({
                      ...p,
                      custom_fields: p.custom_fields.filter((_, i) => i !== idx),
                    }))
                  }
                  className="col-span-1 p-1.5 text-zinc-500 hover:text-rose-400 justify-self-end"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            {draft.custom_fields.length === 0 && (
              <p className="text-xs text-zinc-500 italic">
                No custom fields yet. Add key-value attributes like Eye Color, Population, or Magic Cost.
              </p>
            )}
          </div>
        </section>

        {/* Media Attachment Gallery */}
        <section className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-emerald-400" />
                Media Attachments ({draft.attachments.length})
              </h3>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Copied into portable <code className="text-zinc-400">assets/</code> — supports JPG, PNG, TIFF (auto-decoded preview), GIF, WebP, AVIF, MP4, MP3.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleAttachMedia()}
              className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <Upload className="w-3.5 h-3.5" /> Attach Media
            </button>
          </div>

          {draft.attachments.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {draft.attachments.map((att, idx) => {
                const assetUrl = api.assetUrl(projectPath, att.path);
                const tiffState = tiffPreviews[`${projectPath}::${att.path}`];
                return (
                  <div
                    key={att.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/80 overflow-hidden flex flex-col"
                  >
                    <div className="relative bg-zinc-900 min-h-[140px] flex items-center justify-center overflow-hidden">
                      {att.media_type === "image" && (
                        <img
                          src={assetUrl}
                          alt={att.filename}
                          onClick={() =>
                            setLightboxSrc({
                              src: assetUrl,
                              caption: att.caption || att.filename,
                            })
                          }
                          className="w-full h-44 object-cover cursor-zoom-in hover:scale-[1.02] transition"
                        />
                      )}
                      {att.media_type === "tiff" &&
                        (tiffState?.status === "ok" ? (
                          <img
                            src={tiffState.src}
                            alt={att.filename}
                            onClick={() =>
                              setLightboxSrc({
                                src: tiffState.src,
                                caption: att.caption || att.filename,
                              })
                            }
                            className="w-full h-44 object-cover cursor-zoom-in"
                          />
                        ) : tiffState?.status === "error" ? (
                          <div className="text-xs text-rose-300 p-4 text-center space-y-1">
                            <AlertTriangle className="w-5 h-5 mx-auto text-rose-400" />
                            <div>TIFF preview failed</div>
                            <div className="text-[10px] text-zinc-500 break-all">
                              {tiffState.message}
                            </div>
                          </div>
                        ) : (
                          <div className="text-xs text-zinc-400 p-4 text-center">
                            Decoding TIFF thumbnail...
                          </div>
                        ))}
                      {att.media_type === "video" && (
                        <video
                          src={assetUrl}
                          controls
                          className="w-full h-44 bg-black"
                        />
                      )}
                      {att.media_type === "audio" && (
                        <div className="w-full p-4 flex flex-col items-center gap-2">
                          <Music className="w-8 h-8 text-indigo-400" />
                          <audio src={assetUrl} controls className="w-full" />
                        </div>
                      )}
                      {att.media_type === "other" && (
                        <div className="p-4 text-center text-xs text-zinc-400">
                          <Film className="w-7 h-7 mx-auto mb-1 text-zinc-500" />
                          {att.filename}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            attachments: p.attachments.filter((_, i) => i !== idx),
                          }))
                        }
                        className="absolute top-2 right-2 p-1 rounded-md bg-black/70 text-zinc-300 hover:text-rose-400"
                        title="Remove attachment"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <span className="absolute bottom-2 left-2 text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-black/70 text-zinc-300">
                        {att.media_type}
                      </span>
                    </div>

                    <div className="p-2.5 space-y-1.5">
                      <div className="text-[11px] font-medium text-zinc-300 truncate" title={att.path}>
                        {att.filename}
                      </div>
                      <input
                        type="text"
                        value={att.caption}
                        onChange={(e) =>
                          updateDraft((p) => ({
                            ...p,
                            attachments: p.attachments.map((item, i) =>
                              i === idx ? { ...item, caption: e.target.value } : item
                            ),
                          }))
                        }
                        placeholder="Add caption..."
                        className="w-full px-2 py-1 text-[11px] rounded bg-zinc-900 border border-zinc-800 text-zinc-300 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Typed Bidirectional Links & Automatic Backlinks Panel */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Outgoing Links */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-indigo-400" />
              Outgoing Typed Links ({outgoingLinks.length})
            </h3>

            <form onSubmit={(e) => void handleAddLink(e)} className="space-y-2 p-3 rounded-lg bg-zinc-950/70 border border-zinc-800">
              <div className="flex flex-wrap gap-1 mb-1">
                {LINK_PRESETS.map((preset) => (
                  <button
                    key={preset.forward}
                    type="button"
                    onClick={() => {
                      setForwardLabel(preset.forward);
                      setReverseLabel(preset.reverse);
                    }}
                    className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-indigo-900/60 text-zinc-300 transition"
                  >
                    {preset.forward} / {preset.reverse}
                  </button>
                ))}
              </div>

              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200"
              >
                <option value="">Select target entry...</option>
                {linkableEntries.map((e) => (
                  <option key={e.id} value={e.id}>
                    [{catMap.get(e.category)?.name ?? e.category}] {e.title}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={forwardLabel}
                  onChange={(e) => setForwardLabel(e.target.value)}
                  placeholder="Forward label (e.g. Mentor of)"
                  className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200"
                />
                <input
                  value={reverseLabel}
                  onChange={(e) => setReverseLabel(e.target.value)}
                  placeholder="Reverse label (e.g. Student of)"
                  className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200"
                />
              </div>

              <div className="flex gap-2">
                <input
                  value={linkNotes}
                  onChange={(e) => setLinkNotes(e.target.value)}
                  placeholder="Optional relationship notes..."
                  className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200"
                />
                <button
                  type="submit"
                  disabled={!targetId || linking}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-40"
                >
                  {linking ? "..." : "Link"}
                </button>
              </div>
            </form>

            <div className="space-y-1.5">
              {outgoingLinks.map((l) => {
                const target = entryMap.get(l.target_id);
                const tCat = target ? catMap.get(target.category) : null;
                return (
                  <div
                    key={l.id}
                    className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-zinc-950/60 border border-zinc-800/80 text-xs"
                  >
                    <div>
                      <span className="text-indigo-300 font-semibold">
                        {l.forward_label}
                      </span>{" "}
                      <span className="text-zinc-500">→</span>{" "}
                      <button
                        onClick={() => onNavigateEntry(l.target_id)}
                        className="font-semibold text-zinc-100 hover:text-indigo-300 hover:underline"
                      >
                        {target?.title ?? l.target_id}
                      </button>
                      {tCat && (
                        <span
                          className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full text-zinc-100"
                          style={{ backgroundColor: `${tCat.color}33`, color: tCat.color }}
                        >
                          {tCat.name}
                        </span>
                      )}
                      {l.notes && (
                        <p className="text-[11px] text-zinc-400 mt-1">{l.notes}</p>
                      )}
                    </div>
                    <button
                      onClick={() => void handleRemoveLink(l.id)}
                      className="text-zinc-500 hover:text-rose-400 p-1"
                      title="Delete Link"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
              {outgoingLinks.length === 0 && (
                <p className="text-xs text-zinc-500 italic">No outgoing links yet.</p>
              )}
            </div>
          </div>

          {/* Automatic Backlinks Panel */}
          <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
              <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-400" />
              Automatic Backlinks ({incomingLinks.length})
            </h3>
            <p className="text-[11px] text-zinc-500">
              Entries pointing to <strong>{draft.title}</strong> automatically appear here with their inverse relationship label.
            </p>

            <div className="space-y-1.5">
              {incomingLinks.map((l) => {
                const source = entryMap.get(l.source_id);
                const sCat = source ? catMap.get(source.category) : null;
                return (
                  <div
                    key={l.id}
                    className="flex items-start justify-between gap-2 p-2.5 rounded-lg bg-zinc-950/60 border border-zinc-800/80 text-xs"
                  >
                    <div>
                      <span className="text-emerald-300 font-semibold">
                        {l.reverse_label}
                      </span>{" "}
                      <span className="text-zinc-500">←</span>{" "}
                      <button
                        onClick={() => onNavigateEntry(l.source_id)}
                        className="font-semibold text-zinc-100 hover:text-emerald-300 hover:underline"
                      >
                        {source?.title ?? l.source_id}
                      </button>
                      {sCat && (
                        <span
                          className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full"
                          style={{ backgroundColor: `${sCat.color}33`, color: sCat.color }}
                        >
                          {sCat.name}
                        </span>
                      )}
                      {l.notes && (
                        <p className="text-[11px] text-zinc-400 mt-1">{l.notes}</p>
                      )}
                    </div>
                    <button
                      onClick={() => void handleRemoveLink(l.id)}
                      className="text-zinc-500 hover:text-rose-400 p-1"
                      title="Delete Link"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
              {incomingLinks.length === 0 && (
                <p className="text-xs text-zinc-500 italic">
                  No backlinks yet. Linking another entry to this one will automatically populate this panel.
                </p>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Lightbox Modal */}
      {lightboxSrc && (
        <div
          onClick={() => setLightboxSrc(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-6 cursor-zoom-out"
        >
          <img
            src={lightboxSrc.src}
            alt={lightboxSrc.caption}
            className="max-w-full max-h-[82vh] rounded-xl shadow-2xl border border-zinc-700"
          />
          <p className="text-sm text-zinc-300 mt-3">{lightboxSrc.caption}</p>
        </div>
      )}
    </div>
  );
};
