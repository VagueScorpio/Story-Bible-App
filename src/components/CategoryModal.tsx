import React, { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import type { CategoryDef } from "../types";

const PRESET_COLORS = [
  "#6366f1",
  "#f59e0b",
  "#10b981",
  "#ef4444",
  "#ec4899",
  "#8b5cf6",
  "#06b6d4",
  "#14b8a6",
  "#f97316",
  "#84cc16",
];

interface CategoryModalProps {
  existing?: CategoryDef | null;
  existingIds: string[];
  onSave: (category: CategoryDef, isEdit: boolean) => void;
  onDelete?: (categoryId: string) => void;
  onClose: () => void;
}

export const CategoryModal: React.FC<CategoryModalProps> = ({
  existing,
  existingIds,
  onSave,
  onDelete,
  onClose,
}) => {
  const [name, setName] = useState(existing?.name ?? "");
  const [color, setColor] = useState(existing?.color ?? PRESET_COLORS[0]);
  const [fields, setFields] = useState<string[]>(existing?.default_fields ?? []);
  const [newField, setNewField] = useState("");

  const addField = () => {
    const trimmed = newField.trim();
    if (!trimmed) return;
    if (!fields.includes(trimmed)) {
      setFields([...fields, trimmed]);
    }
    setNewField("");
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    let id = existing?.id;
    if (!id) {
      const baseSlug =
        name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || `cat-${Date.now()}`;
      const used = new Set(existingIds);
      id = baseSlug;
      let suffix = 2;
      while (used.has(id)) {
        id = `${baseSlug}-${suffix}`;
        suffix += 1;
      }
    }
    onSave(
      {
        id,
        name: name.trim(),
        color,
        icon: existing?.icon ?? "tag",
        built_in: existing?.built_in ?? false,
        default_fields: fields,
      },
      Boolean(existing)
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <h2 className="text-base font-semibold text-zinc-100">
            {existing ? `Edit Category: ${existing.name}` : "Create Custom Category"}
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              Category Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Magic Systems, Ships, Deities"
              autoFocus
              className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              Accent Color
            </label>
            <div className="flex items-center gap-2 flex-wrap">
              {PRESET_COLORS.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setColor(c)}
                  className={`w-7 h-7 rounded-full transition transform ${
                    color === c
                      ? "ring-2 ring-white ring-offset-2 ring-offset-zinc-900 scale-110"
                      : "opacity-75 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              Default Custom Fields (Auto-added to new entries)
            </label>
            <div className="flex gap-2 mb-2">
              <input
                type="text"
                value={newField}
                onChange={(e) => setNewField(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addField();
                  }
                }}
                placeholder="Field name (e.g., Source, Cost)"
                className="flex-1 px-3 py-1.5 text-sm rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                onClick={addField}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm flex items-center gap-1"
              >
                <Plus className="w-4 h-4" /> Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {fields.map((f, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-md bg-zinc-800 text-zinc-200 border border-zinc-700"
                >
                  {f}
                  <button
                    type="button"
                    onClick={() => setFields(fields.filter((_, i) => i !== idx))}
                    className="text-zinc-400 hover:text-rose-400"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {fields.length === 0 && (
                <span className="text-xs text-zinc-500 italic">
                  No default fields yet.
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-zinc-800">
            {existing && !existing.built_in && onDelete ? (
              <button
                type="button"
                onClick={() => onDelete(existing.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-rose-400 hover:bg-rose-950/60 flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete Category
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 rounded-lg text-sm text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white"
              >
                Save Category
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
