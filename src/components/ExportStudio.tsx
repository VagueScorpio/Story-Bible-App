import React, { useMemo, useState } from "react";
import {
  Bookmark,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Printer,
  Save,
  Trash2,
  Plus,
} from "lucide-react";
import { api } from "../api";
import type {
  CategoryDef,
  Entry,
  ExportPreset,
  ExportTemplate,
} from "../types";

const BUILTIN_TEMPLATE_IDS = new Set([
  "full-story-bible",
  "formatted-character-sketch",
  "chronological-event-log",
]);

interface ExportStudioProps {
  projectTitle: string;
  categories: CategoryDef[];
  entries: Entry[];
  presets: ExportPreset[];
  templates: ExportTemplate[];
  onSavePresets: (presets: ExportPreset[]) => Promise<void>;
  onSaveTemplate: (template: ExportTemplate) => Promise<ExportTemplate[]>;
  onDeleteTemplate: (templateId: string, scope: string) => Promise<ExportTemplate[]>;
}

const FORMAT_OPTIONS = [
  { id: "markdown", label: "Markdown (.md)", ext: "md", desc: "Tera-rendered clean Markdown" },
  { id: "docx", label: "Word (.docx)", ext: "docx", desc: "Headings, tables & embedded images" },
  { id: "xlsx", label: "Excel (.xlsx)", ext: "xlsx", desc: "Multi-tab workbook or flat filterable table" },
  { id: "pdf", label: "PDF (.pdf)", ext: "pdf", desc: "Pure-Rust paginated print-ready PDF" },
] as const;

export const ExportStudio: React.FC<ExportStudioProps> = ({
  projectTitle,
  categories,
  entries,
  presets,
  templates,
  onSavePresets,
  onSaveTemplate,
  onDeleteTemplate,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<"export" | "templates">("export");

  // Export configuration state
  const [format, setFormat] = useState<string>("markdown");
  const [templateId, setTemplateId] = useState<string>(
    templates[0]?.id ?? "full-story-bible"
  );
  const [selectionMode, setSelectionMode] = useState<"categories" | "entries">("categories");
  const [selectedCategories, setSelectedCategories] = useState<string[]>(
    categories.map((c) => c.id)
  );
  const [selectedEntryIds, setSelectedEntryIds] = useState<string[]>([]);
  const [excelMode, setExcelMode] = useState<"multi_tab" | "flat_table">("multi_tab");
  const [includeImages, setIncludeImages] = useState<boolean>(true);

  const [presetName, setPresetName] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Template Editor state
  const [editingTpl, setEditingTpl] = useState<ExportTemplate>(
    templates[0] ?? {
      id: "custom-template",
      name: "Custom Template",
      description: "",
      scope: "project",
      body: "# {{ project.title }}\n",
    }
  );
  const [previewOutput, setPreviewOutput] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const isEditingBuiltIn =
    editingTpl.scope === "builtin" || BUILTIN_TEMPLATE_IDS.has(editingTpl.id);

  const matchedCount = useMemo(() => {
    if (selectionMode === "entries") {
      const validIds = new Set(entries.map((e) => e.id));
      return selectedEntryIds.filter((id) => validIds.has(id)).length;
    }
    if (selectedCategories.length === 0) return 0;
    const set = new Set(selectedCategories);
    return entries.filter((e) => set.has(e.category)).length;
  }, [selectionMode, selectedEntryIds, selectedCategories, entries]);

  const effectiveCategories =
    selectionMode === "categories" ? selectedCategories : [];
  const effectiveEntryIds =
    selectionMode === "entries" ? selectedEntryIds : [];

  const handleLoadPreset = (preset: ExportPreset) => {
    setFormat(preset.format);
    setTemplateId(
      templates.some((t) => t.id === preset.template_id)
        ? preset.template_id
        : templates[0]?.id ?? "full-story-bible"
    );
    setExcelMode(
      preset.excel_mode === "flat_table" ? "flat_table" : "multi_tab"
    );
    setIncludeImages(preset.include_images);
    if (preset.selected_entry_ids.length > 0) {
      setSelectionMode("entries");
      setSelectedEntryIds(preset.selected_entry_ids);
    } else {
      setSelectionMode("categories");
      setSelectedCategories(
        preset.selected_categories.length > 0
          ? preset.selected_categories
          : categories.map((c) => c.id)
      );
    }
    setStatusMsg(`Loaded preset "${preset.name}"`);
    setErrorMsg(null);
  };

  const handleSavePreset = async () => {
    const name = presetName.trim();
    if (!name) return;
    setErrorMsg(null);
    try {
      const next: ExportPreset = {
        id: `preset-${Date.now()}`,
        name,
        format,
        template_id: templateId,
        selected_categories: effectiveCategories,
        selected_entry_ids: effectiveEntryIds,
        excel_mode: excelMode,
        include_images: includeImages,
        updated_at: new Date().toISOString(),
      };
      await onSavePresets([next, ...presets]);
      setPresetName("");
      setStatusMsg(`Saved export preset "${name}" to export_presets.json`);
    } catch (err) {
      setErrorMsg(`Failed to save preset: ${String(err)}`);
    }
  };

  const handleDeletePreset = async (id: string) => {
    setErrorMsg(null);
    try {
      await onSavePresets(presets.filter((p) => p.id !== id));
    } catch (err) {
      setErrorMsg(`Failed to delete preset: ${String(err)}`);
    }
  };

  const handleRunExport = async () => {
    if (matchedCount === 0) {
      setErrorMsg("Select at least one category or entry before exporting.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    const fmtObj = FORMAT_OPTIONS.find((f) => f.id === format) ?? FORMAT_OPTIONS[0];
    const safeTitle =
      projectTitle.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") ||
      "story_bible";

    try {
      const outputPath = await api.pickExportOutput(
        safeTitle,
        fmtObj.ext,
        fmtObj.label
      );
      if (!outputPath) return;

      setBusy(true);
      const res = await api.runExport({
        format,
        output_path: outputPath,
        template_id: templateId,
        selection_mode: selectionMode,
        selected_categories: effectiveCategories,
        selected_entry_ids: effectiveEntryIds,
        excel_mode: excelMode,
        include_images: includeImages,
      });
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePrintRichHtml = async () => {
    if (matchedCount === 0) {
      setErrorMsg("Select at least one category or entry before printing.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const html = await api.renderPrintHtml({
        templateId,
        selectionMode,
        selectedCategories: effectiveCategories,
        selectedEntryIds: effectiveEntryIds,
        includeImages,
      });

      // Print via a clean hidden same-origin iframe (reliable in WebKitGTK & WebView2 without popup blockers)
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.srcdoc = html;
      document.body.appendChild(iframe);

      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          setStatusMsg("Opened print dialog for Print-to-PDF.");
        } catch {
          setErrorMsg("Print dialog unavailable — use Save Print HTML instead.");
        } finally {
          setTimeout(() => iframe.remove(), 2000);
        }
      };
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSavePrintHtml = async () => {
    if (matchedCount === 0) {
      setErrorMsg("Select at least one category or entry before saving HTML.");
      return;
    }
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const safeTitle =
        projectTitle.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") ||
        "story_bible";
      const out = await api.pickExportOutput(
        `${safeTitle}_print`,
        "html",
        "Print-Ready HTML"
      );
      if (!out) return;
      setBusy(true);
      const res = await api.runExport({
        format: "html",
        output_path: out,
        template_id: templateId,
        selection_mode: selectionMode,
        selected_categories: effectiveCategories,
        selected_entry_ids: effectiveEntryIds,
        excel_mode: excelMode,
        include_images: includeImages,
      });
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewTemplate = async () => {
    setPreviewError(null);
    try {
      const rendered = await api.previewExportTemplate({
        templateBody: editingTpl.body,
        selectionMode,
        selectedCategories: effectiveCategories,
        selectedEntryIds: effectiveEntryIds,
      });
      setPreviewOutput(rendered);
    } catch (err) {
      setPreviewError(String(err));
    }
  };

  const handleSaveTemplate = async () => {
    setErrorMsg(null);
    try {
      const toSave: ExportTemplate = {
        ...editingTpl,
        scope: isEditingBuiltIn ? "project" : editingTpl.scope,
        id: isEditingBuiltIn
          ? `${editingTpl.id}-custom-${Date.now().toString().slice(-4)}`
          : editingTpl.id,
        name: isEditingBuiltIn
          ? `${editingTpl.name} (Custom)`
          : editingTpl.name,
      };
      const updated = await onSaveTemplate(toSave);
      const savedMatch =
        updated.find((t) => t.id === toSave.id && t.scope === toSave.scope) ??
        toSave;
      setEditingTpl(savedMatch);
      setStatusMsg(`Saved template "${savedMatch.name}" (${savedMatch.scope})`);
    } catch (err) {
      setErrorMsg(`Failed to save template: ${String(err)}`);
    }
  };

  const handleDeleteCurrentTemplate = async () => {
    if (isEditingBuiltIn) return;
    setErrorMsg(null);
    try {
      const deletedId = editingTpl.id;
      const updated = await onDeleteTemplate(editingTpl.id, editingTpl.scope);
      const fallback = updated[0] ?? {
        id: "full-story-bible",
        name: "Full Story Bible",
        description: "",
        scope: "builtin",
        body: "",
      };
      setEditingTpl(fallback);
      if (templateId === deletedId) {
        setTemplateId(fallback.id);
      }
      setPreviewOutput(null);
      setStatusMsg(`Deleted template "${editingTpl.name}"`);
    } catch (err) {
      setErrorMsg(`Failed to delete template: ${String(err)}`);
    }
  };

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Sub-navigation */}
      <div className="px-6 py-3 border-b border-zinc-800 bg-zinc-900/60 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveSubTab("export")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeSubTab === "export"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            }`}
          >
            <Download className="w-3.5 h-3.5" /> Export & Presets
          </button>
          <button
            onClick={() => setActiveSubTab("templates")}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeSubTab === "templates"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" /> Tera Template Editor ({templates.length})
          </button>
        </div>
        <span className="text-xs text-zinc-500">
          Pure Rust Export Engine · Tera + docx-rs + rust_xlsxwriter + PDF
        </span>
      </div>

      {statusMsg && (
        <div className="mx-6 mt-3 px-4 py-2 rounded-lg bg-emerald-950/60 border border-emerald-700/50 text-emerald-200 text-xs flex items-center gap-2 shrink-0">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="break-all">{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="mx-6 mt-3 px-4 py-2 rounded-lg bg-rose-950/60 border border-rose-700/50 text-rose-200 text-xs shrink-0">
          {errorMsg}
        </div>
      )}

      {activeSubTab === "export" ? (
        <div className="flex-1 overflow-y-auto p-6">
          <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Selection & Format */}
            <div className="lg:col-span-8 space-y-5">
              {/* Format cards */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  1. Choose Output Format
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {FORMAT_OPTIONS.map((opt) => {
                    const active = format === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => setFormat(opt.id)}
                        className={`text-left p-3.5 rounded-xl border transition ${
                          active
                            ? "bg-indigo-950/50 border-indigo-500 text-zinc-100"
                            : "bg-zinc-900/60 border-zinc-800 text-zinc-300 hover:border-zinc-700"
                        }`}
                      >
                        <div className="flex items-center gap-2 font-semibold text-sm">
                          {opt.id === "xlsx" ? (
                            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <FileText className="w-4 h-4 text-indigo-400" />
                          )}
                          {opt.label}
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-1">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Format-Specific Options */}
              <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  2. Template & Format Options
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-zinc-400 mb-1.5">
                      {format === "xlsx"
                        ? "Export Template (not used for Excel workbooks)"
                        : "Export Template (Markdown / Word / PDF / Print HTML)"}
                    </label>
                    <select
                      value={templateId}
                      disabled={format === "xlsx"}
                      onChange={(e) => setTemplateId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200 disabled:opacity-45"
                    >
                      {templates.map((t) => (
                        <option key={`${t.scope}-${t.id}`} value={t.id}>
                          [{t.scope.toUpperCase()}] {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {format === "xlsx" ? (
                    <div>
                      <label className="block text-xs text-zinc-400 mb-1.5">
                        Excel Workbook Mode
                      </label>
                      <select
                        value={excelMode}
                        onChange={(e) =>
                          setExcelMode(
                            e.target.value === "flat_table"
                              ? "flat_table"
                              : "multi_tab"
                          )
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200"
                      >
                        <option value="multi_tab">
                          Multi-Tab Workbook (Characters, Timeline, Places, Relationships...)
                        </option>
                        <option value="flat_table">
                          Flat Filterable Table (All Selected Entries)
                        </option>
                      </select>
                    </div>
                  ) : (
                    <div className="flex items-end">
                      <label className="flex items-center gap-2 text-xs text-zinc-300 bg-zinc-950 border border-zinc-800 px-3 py-2 rounded-lg cursor-pointer w-full">
                        <input
                          type="checkbox"
                          checked={includeImages}
                          onChange={(e) => setIncludeImages(e.target.checked)}
                          className="accent-indigo-500"
                        />
                        Embed images from <code className="text-zinc-400">assets/</code> (DOCX & Print HTML)
                      </label>
                    </div>
                  )}
                </div>
              </section>

              {/* Entry / Category Selection */}
              <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    3. Select Content ({matchedCount} entries selected)
                  </h3>
                  <div className="flex items-center bg-zinc-950 rounded-lg p-0.5 border border-zinc-800 text-xs">
                    <button
                      onClick={() => setSelectionMode("categories")}
                      className={`px-3 py-1 rounded-md transition ${
                        selectionMode === "categories"
                          ? "bg-indigo-600 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      By Categories
                    </button>
                    <button
                      onClick={() => setSelectionMode("entries")}
                      className={`px-3 py-1 rounded-md transition ${
                        selectionMode === "entries"
                          ? "bg-indigo-600 text-white"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Specific Entries
                    </button>
                  </div>
                </div>

                {selectionMode === "categories" ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        onClick={() =>
                          setSelectedCategories(categories.map((c) => c.id))
                        }
                        className="text-indigo-400 hover:underline"
                      >
                        Select All
                      </button>
                      <span className="text-zinc-600">·</span>
                      <button
                        onClick={() => setSelectedCategories([])}
                        className="text-zinc-400 hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {categories.map((cat) => {
                        const checked = selectedCategories.includes(cat.id);
                        const count = entries.filter(
                          (e) => e.category === cat.id
                        ).length;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() =>
                              setSelectedCategories((prev) =>
                                checked
                                  ? prev.filter((id) => id !== cat.id)
                                  : [...prev, cat.id]
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-2 transition ${
                              checked
                                ? "bg-indigo-950/60 border-indigo-500 text-zinc-100"
                                : "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: cat.color }}
                            />
                            {cat.name}
                            <span className="text-[10px] opacity-70">({count})</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        onClick={() => setSelectedEntryIds(entries.map((e) => e.id))}
                        className="text-indigo-400 hover:underline"
                      >
                        Select All
                      </button>
                      <span className="text-zinc-600">·</span>
                      <button
                        onClick={() => setSelectedEntryIds([])}
                        className="text-zinc-400 hover:underline"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="max-h-52 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
                      {entries.map((e) => {
                        const checked = selectedEntryIds.includes(e.id);
                        return (
                          <label
                            key={e.id}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                              checked
                                ? "bg-indigo-950/50 border-indigo-600/60 text-zinc-100"
                                : "bg-zinc-950/60 border-zinc-800 text-zinc-400"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedEntryIds((prev) =>
                                  checked
                                    ? prev.filter((id) => id !== e.id)
                                    : [...prev, e.id]
                                )
                              }
                              className="accent-indigo-500"
                            />
                            <span className="truncate flex-1">{e.title}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* Export Action Buttons */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={() => void handleRunExport()}
                  disabled={busy || matchedCount === 0}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center gap-2 shadow-lg shadow-indigo-950/40 transition disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  {busy ? "Exporting..." : `Export ${format.toUpperCase()}...`}
                </button>
                <button
                  onClick={() => void handlePrintRichHtml()}
                  disabled={busy || matchedCount === 0}
                  className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-sm font-medium flex items-center gap-2 transition disabled:opacity-50"
                >
                  <Printer className="w-4 h-4 text-amber-400" />
                  Print to PDF
                </button>
                <button
                  onClick={() => void handleSavePrintHtml()}
                  disabled={busy || matchedCount === 0}
                  className="px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 text-xs font-medium transition disabled:opacity-50"
                >
                  Save Print HTML...
                </button>
              </div>
            </div>

            {/* Right: Saved Export Presets */}
            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                  <Bookmark className="w-3.5 h-3.5 text-amber-400" />
                  Saved Export Presets
                </h3>

                <div className="flex gap-2">
                  <input
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="Preset name (e.g. Cast Sheet)..."
                    className="flex-1 px-2.5 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
                  />
                  <button
                    onClick={() => void handleSavePreset()}
                    disabled={!presetName.trim()}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold disabled:opacity-40"
                  >
                    Save
                  </button>
                </div>

                <div className="space-y-2 pt-1">
                  {presets.map((p) => (
                    <div
                      key={p.id}
                      className="p-2.5 rounded-lg bg-zinc-950/70 border border-zinc-800 flex items-start justify-between gap-2"
                    >
                      <button
                        onClick={() => handleLoadPreset(p)}
                        className="text-left flex-1 group"
                      >
                        <div className="text-xs font-semibold text-zinc-200 group-hover:text-indigo-300">
                          {p.name}
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-0.5 uppercase">
                          {p.format} · {p.template_id}
                        </div>
                      </button>
                      <button
                        onClick={() => void handleDeletePreset(p.id)}
                        className="p-1 text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {presets.length === 0 && (
                    <p className="text-xs text-zinc-500 italic">
                      No saved presets yet. Configure your export and save a reusable recipe.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Tera Template Editor */
        <div className="flex-1 flex overflow-hidden">
          {/* Template list */}
          <aside className="w-72 border-r border-zinc-800 bg-zinc-900/40 flex flex-col shrink-0">
            <div className="p-3.5 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Templates
              </span>
              <button
                onClick={() => {
                  setEditingTpl({
                    id: `custom-${Date.now()}`,
                    name: "New Custom Template",
                    description: "Custom Tera export template",
                    scope: "project",
                    body: `# {{ project.title }}\n\n{% for entry in entries %}\n## {{ entry.title }} ({{ entry.category_name }})\n{{ entry.summary }}\n\n{{ entry.body }}\n---\n{% endfor %}\n`,
                  });
                  setPreviewOutput(null);
                  setPreviewError(null);
                }}
                className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                title="New Custom Template"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
              {templates.map((t) => {
                const active = editingTpl.id === t.id && editingTpl.scope === t.scope;
                return (
                  <button
                    key={`${t.scope}-${t.id}`}
                    onClick={() => {
                      setEditingTpl(t);
                      setPreviewOutput(null);
                      setPreviewError(null);
                    }}
                    className={`w-full text-left p-2.5 rounded-lg border transition ${
                      active
                        ? "bg-indigo-950/60 border-indigo-500 text-zinc-100"
                        : "bg-zinc-950/50 border-zinc-800 text-zinc-300 hover:bg-zinc-900"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold truncate">{t.name}</span>
                      <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                        {t.scope}
                      </span>
                    </div>
                    {t.description && (
                      <p className="text-[11px] text-zinc-500 mt-1 line-clamp-2">
                        {t.description}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Editor + Live Preview */}
          <div className="flex-1 flex flex-col overflow-hidden p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                <input
                  value={editingTpl.name}
                  onChange={(e) =>
                    setEditingTpl((p) => ({ ...p, name: e.target.value }))
                  }
                  className="px-3 py-1.5 text-sm font-semibold rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 flex-1"
                />
                <select
                  value={isEditingBuiltIn ? "builtin" : editingTpl.scope}
                  disabled={isEditingBuiltIn}
                  onChange={(e) =>
                    setEditingTpl((p) => ({ ...p, scope: e.target.value }))
                  }
                  className="px-2.5 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200 disabled:opacity-60"
                >
                  {isEditingBuiltIn && (
                    <option value="builtin">Built-in (Save creates a custom copy)</option>
                  )}
                  <option value="project">Project Template (templates/)</option>
                  <option value="global">Global Portable Template (data/templates/)</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => void handlePreviewTemplate()}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium flex items-center gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5 text-indigo-400" /> Live Preview
                </button>
                <button
                  onClick={() =>
                    setEditingTpl((p) => ({
                      ...p,
                      id: `${p.id}-copy-${Date.now().toString().slice(-4)}`,
                      name: `${p.name} (Copy)`,
                      scope: "project",
                    }))
                  }
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" /> Duplicate
                </button>
                <button
                  onClick={() => void handleSaveTemplate()}
                  className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {isEditingBuiltIn ? "Save as Custom" : "Save Template"}
                </button>
                {!isEditingBuiltIn && (
                  <button
                    onClick={() => void handleDeleteCurrentTemplate()}
                    className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-950/50"
                    title="Delete Template"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="text-[11px] text-zinc-500 bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-2">
              <strong className="text-zinc-300">Tera Context Variables:</strong>{" "}
              <code>project</code>, <code>entries</code>, <code>characters</code>,{" "}
              <code>events_chronological</code>, <code>categories_grouped</code>,{" "}
              <code>links</code>, <code>calendars</code>, <code>generated_at</code>
            </div>

            {previewError && (
              <div className="px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-800 text-rose-200 text-xs font-mono">
                {previewError}
              </div>
            )}

            <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-4 min-h-0">
              <textarea
                value={editingTpl.body}
                onChange={(e) =>
                  setEditingTpl((p) => ({ ...p, body: e.target.value }))
                }
                spellCheck={false}
                className="w-full h-full p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-indigo-100 focus:outline-none focus:border-indigo-500 resize-none"
              />
              <div className="h-full rounded-xl bg-zinc-900/60 border border-zinc-800 p-4 overflow-y-auto">
                <div className="text-[11px] uppercase tracking-wider font-semibold text-zinc-500 mb-2">
                  Rendered Preview
                </div>
                {previewOutput != null ? (
                  <pre className="whitespace-pre-wrap text-xs text-zinc-200 font-mono leading-relaxed">
                    {previewOutput}
                  </pre>
                ) : (
                  <p className="text-xs text-zinc-500 italic">
                    Click "Live Preview" to render this Tera template against your active Story Bible project.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
