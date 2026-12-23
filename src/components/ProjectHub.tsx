import React, { useState } from "react";
import {
  BookMarked,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Plus,
  X,
  Clock,
  User,
} from "lucide-react";
import { api } from "../api";
import type { ProjectSummary } from "../types";

interface ProjectHubProps {
  portableRoot: string;
  projects: ProjectSummary[];
  activeProjectPath: string | null;
  isModal?: boolean;
  onClose?: () => void;
  onOpenProject: (path: string) => Promise<void>;
  onCreateProject: (params: {
    title: string;
    author: string;
    description: string;
    customParentDir?: string | null;
  }) => Promise<void>;
}

export const ProjectHub: React.FC<ProjectHubProps> = ({
  portableRoot,
  projects,
  activeProjectPath,
  isModal = false,
  onClose,
  onOpenProject,
  onCreateProject,
}) => {
  const [showCreate, setShowCreate] = useState(projects.length === 0);
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [description, setDescription] = useState("");
  const [customDir, setCustomDir] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Please enter a project title.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreateProject({
        title: title.trim(),
        author: author.trim(),
        description: description.trim(),
        customParentDir: customDir,
      });
      setTitle("");
      setAuthor("");
      setDescription("");
      setCustomDir(null);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleImportExternal = async () => {
    setError(null);
    try {
      const folder = await api.pickFolder("Open or Import Story Bible Project Folder");
      if (!folder) return;
      setBusy(true);
      await onOpenProject(folder);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePickCustomParent = async () => {
    setError(null);
    try {
      const folder = await api.pickFolder("Choose Parent Folder for New Project");
      if (folder) setCustomDir(folder);
    } catch (err) {
      setError(`Could not open folder picker: ${String(err)}`);
    }
  };

  const content = (
    <div className="w-full max-w-4xl rounded-2xl border border-zinc-800 bg-zinc-900/95 shadow-2xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-5 border-b border-zinc-800 bg-gradient-to-r from-indigo-950/60 via-zinc-900 to-zinc-900">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <BookMarked className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-zinc-100">
              Story Bible
            </h1>
            <p className="text-xs text-zinc-400 flex items-center gap-1.5 mt-0.5">
              <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
              <span>Portable Root:</span>
              <code className="text-zinc-300 bg-zinc-800/80 px-1.5 py-0.5 rounded text-[11px] truncate max-w-md">
                {portableRoot || "."}
              </code>
            </p>
          </div>
        </div>
        {isModal && onClose && (
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-zinc-800/80 bg-zinc-900/60">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowCreate(false)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium transition ${
              !showCreate
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            }`}
          >
            Projects ({projects.length})
          </button>
          <button
            onClick={() => setShowCreate(true)}
            className={`px-3.5 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 transition ${
              showCreate
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            }`}
          >
            <Plus className="w-4 h-4" />
            New Project
          </button>
        </div>

        <button
          onClick={handleImportExternal}
          disabled={busy}
          className="px-3.5 py-1.5 rounded-lg text-sm font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center gap-2 transition disabled:opacity-50"
        >
          <FolderOpen className="w-4 h-4 text-amber-400" />
          Open / Import External Folder
        </button>
      </div>

      {error && (
        <div className="mx-6 mt-4 px-4 py-2.5 rounded-lg bg-rose-950/60 border border-rose-800/60 text-rose-200 text-sm">
          {error}
        </div>
      )}

      {/* Body */}
      <div className="p-6 max-h-[65vh] overflow-y-auto">
        {showCreate ? (
          <form onSubmit={handleCreate} className="space-y-4 max-w-xl mx-auto">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Project Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., The Ashen Crown"
                autoFocus
                className="w-full px-3.5 py-2.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
              />
              <p className="text-[11px] text-zinc-500 mt-1">
                Folder name matches your project title for easy cross-platform portability.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Author
              </label>
              <input
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Author or team name"
                className="w-full px-3.5 py-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Description / Premise
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Brief logline or world overview..."
                className="w-full px-3.5 py-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500 resize-none"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium text-zinc-300">Storage Location</div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 break-all">
                    {customDir
                      ? `${customDir}/${title || "<Title>"}`
                      : `${portableRoot}/projects/${title || "<Title>"}`}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {customDir && (
                    <button
                      type="button"
                      onClick={() => setCustomDir(null)}
                      className="text-xs text-zinc-400 hover:text-zinc-200 px-2 py-1"
                    >
                      Use Portable
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePickCustomParent}
                    className="text-xs px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center gap-1"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    Choose Folder
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-lg text-sm text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2 rounded-lg text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition disabled:opacity-50"
              >
                {busy ? "Creating..." : "Create Story Bible"}
              </button>
            </div>
          </form>
        ) : projects.length === 0 ? (
          <div className="text-center py-12">
            <BookMarked className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
            <h2 className="text-base font-semibold text-zinc-200">
              No Story Bible projects yet
            </h2>
            <p className="text-sm text-zinc-500 mt-1 mb-5">
              Create your first portable worldbuilding project or open an existing folder.
            </p>
            <button
              onClick={() => setShowCreate(true)}
              className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" /> Create New Project
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {projects.map((p) => {
              const isActive = activeProjectPath === p.path;
              return (
                <button
                  key={p.path}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setError(null);
                    try {
                      await onOpenProject(p.path);
                    } catch (err) {
                      setError(String(err));
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className={`text-left p-4 rounded-xl border transition group ${
                    isActive
                      ? "bg-indigo-950/40 border-indigo-500/60"
                      : "bg-zinc-950/60 border-zinc-800 hover:border-indigo-500/40 hover:bg-zinc-900"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-zinc-100 group-hover:text-indigo-300 transition">
                      {p.title}
                    </h3>
                    <span
                      className={`text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full shrink-0 ${
                        p.is_internal
                          ? "bg-emerald-950 text-emerald-300 border border-emerald-800/60"
                          : "bg-amber-950 text-amber-300 border border-amber-800/60"
                      }`}
                    >
                      {p.is_internal ? "Portable" : "External"}
                    </span>
                  </div>
                  {p.description && (
                    <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2">
                      {p.description}
                    </p>
                  )}
                  <div className="flex items-center gap-3 mt-3 text-[11px] text-zinc-500">
                    {p.author && (
                      <span className="flex items-center gap-1">
                        <User className="w-3 h-3" /> {p.author}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />{" "}
                      {Number.isNaN(Date.parse(p.updated_at))
                        ? "—"
                        : new Date(p.updated_at).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="text-[10px] text-zinc-600 mt-2 truncate font-mono">
                    {p.path}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
        {content}
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full bg-zinc-950 flex items-center justify-center p-6">
      {content}
    </div>
  );
};
