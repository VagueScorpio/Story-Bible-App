import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownAZ,
  ArrowUpAZ,
  BookMarked,
  BookOpen,
  Calendar,
  Clock,
  Download,
  FolderKanban,
  GitBranch,
  Layers,
  MapPin,
  Plus,
  Search,
  Settings2,
  Shield,
  Sword,
  Tag,
  Users,
} from "lucide-react";
import { api } from "./api";
import { CalendarManager } from "./components/CalendarManager";
import { CategoryModal } from "./components/CategoryModal";
import { EntryEditor } from "./components/EntryEditor";
import { ExportStudio } from "./components/ExportStudio";
import { ProjectHub } from "./components/ProjectHub";
import { TimelineView } from "./components/TimelineView";
import type {
  CalendarDef,
  CategoryDef,
  CharacterTier,
  Entry,
  ExportPreset,
  ExportTemplate,
  LinkItem,
  LoadedProject,
  ProjectSummary,
  SortDirection,
  SortField,
  WorkspaceTab,
} from "./types";
import {
  compareEntryDates,
  computeProjectContinuity,
  formatEntryDate,
} from "./utils/continuity";

function renderCategoryIcon(icon: string, className = "w-4 h-4") {
  switch (icon) {
    case "users":
      return <Users className={className} />;
    case "calendar":
      return <Calendar className={className} />;
    case "map-pin":
      return <MapPin className={className} />;
    case "shield":
      return <Shield className={className} />;
    case "sword":
      return <Sword className={className} />;
    case "book-open":
      return <BookOpen className={className} />;
    case "git-branch":
      return <GitBranch className={className} />;
    default:
      return <Tag className={className} />;
  }
}

const TIER_RANK: Record<string, number> = {
  Main: 0,
  Secondary: 1,
  Peripheral: 2,
};

export function App() {
  const [portableRoot, setPortableRoot] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<LoadedProject | null>(null);
  const [loadingInit, setLoadingInit] = useState(true);
  const [showProjectHub, setShowProjectHub] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("entries");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortField, setSortField] = useState<SortField>("updated");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);

  const [categoryModalTarget, setCategoryModalTarget] = useState<
    CategoryDef | "new" | null
  >(null);

  const refreshProjectsList = async () => {
    const list = await api.listProjects();
    setProjects(list);
    return list;
  };

  useEffect(() => {
    const init = async () => {
      try {
        const [root, cfg] = await api.getPortableInfo();
        setPortableRoot(root);
        await refreshProjectsList();
        if (cfg.last_project_path) {
          try {
            const loaded = await api.openProject(cfg.last_project_path);
            setProject(loaded);
            setSelectedEntryId(loaded.entries[0]?.id ?? null);
          } catch {
            // Last project moved/removed; stay on Project Hub
          }
        }
      } catch (err) {
        console.error("Initialization error:", err);
      } finally {
        setLoadingInit(false);
      }
    };
    void init();
  }, []);

  const handleOpenProject = async (path: string) => {
    const loaded = await api.openProject(path);
    setProject(loaded);
    setSelectedCategory("all");
    setSelectedEntryId(loaded.entries[0]?.id ?? null);
    setActiveTab("entries");
    setShowProjectHub(false);
    await refreshProjectsList();
  };

  const handleCreateProject = async (params: {
    title: string;
    author: string;
    description: string;
    customParentDir?: string | null;
  }) => {
    const loaded = await api.createProject(params);
    setProject(loaded);
    setSelectedCategory("all");
    setSelectedEntryId(null);
    setActiveTab("entries");
    setShowProjectHub(false);
    await refreshProjectsList();
  };

  const handleCreateEntry = async (forcedCategory?: string) => {
    if (!project) return;
    const catId =
      forcedCategory ??
      (selectedCategory === "all"
        ? project.meta.categories[0]?.id ?? "characters"
        : selectedCategory);
    const catDef = project.meta.categories.find((c) => c.id === catId);
    const now = new Date().toISOString();

    const fresh: Entry = {
      id: "",
      title: `Untitled ${catDef?.name?.replace(/s$/, "") ?? "Entry"}`,
      category: catId,
      summary: "",
      tags: [],
      character_tier: catId === "characters" ? ("Main" as CharacterTier) : null,
      lifespan:
        catId === "characters"
          ? {
              calendar_id: project.calendars[0]?.id ?? "gregorian",
              birth_year: null,
              death_year: null,
              birth_display: "",
              death_display: "",
            }
          : null,
      date:
        catId === "events"
          ? {
              calendar_id: project.calendars[0]?.id ?? "gregorian",
              era_id: null,
              year: null,
              month: null,
              day: null,
              display_text: "",
              time_elapsed: "",
            }
          : null,
      custom_fields: (catDef?.default_fields ?? []).map((key) => ({
        key,
        value: "",
      })),
      attachments: [],
      created_at: now,
      updated_at: now,
      body: "",
      file_path: "",
    };

    const saved = await api.saveEntry(fresh);
    setProject((prev) =>
      prev ? { ...prev, entries: [saved, ...prev.entries] } : prev
    );
    setSelectedEntryId(saved.id);
    setActiveTab("entries");
  };

  const handleSaveEntry = async (entry: Entry) => {
    const saved = await api.saveEntry(entry);
    setProject((prev) => {
      if (!prev) return prev;
      const exists = prev.entries.some((e) => e.id === saved.id);
      return {
        ...prev,
        entries: exists
          ? prev.entries.map((e) => (e.id === saved.id ? saved : e))
          : [saved, ...prev.entries],
      };
    });
  };

  const handleDeleteEntry = async (entryId: string) => {
    await api.deleteEntry(entryId);
    setProject((prev) => {
      if (!prev) return prev;
      const remaining = prev.entries.filter((e) => e.id !== entryId);
      const remainingLinks = prev.links.filter(
        (l) => l.source_id !== entryId && l.target_id !== entryId
      );
      if (selectedEntryId === entryId) {
        setSelectedEntryId(remaining[0]?.id ?? null);
      }
      return { ...prev, entries: remaining, links: remainingLinks };
    });
  };

  const handleSaveLinks = async (links: LinkItem[]) => {
    const saved = await api.saveLinks(links);
    setProject((prev) => (prev ? { ...prev, links: saved } : prev));
  };

  const handleSaveCalendars = async (calendars: CalendarDef[]) => {
    const saved = await api.saveCalendars(calendars);
    setProject((prev) => (prev ? { ...prev, calendars: saved } : prev));
  };

  const handleSaveCategory = async (category: CategoryDef) => {
    if (!project) return;
    const exists = project.meta.categories.some((c) => c.id === category.id);
    const updatedCats = exists
      ? project.meta.categories.map((c) => (c.id === category.id ? category : c))
      : [...project.meta.categories, category];
    const savedMeta = await api.saveProjectMeta({
      ...project.meta,
      categories: updatedCats,
    });
    setProject((prev) => (prev ? { ...prev, meta: savedMeta } : prev));
    setCategoryModalTarget(null);
  };

  const handleDeleteCategory = async (categoryId: string) => {
    if (!project) return;
    const updatedCats = project.meta.categories.filter((c) => c.id !== categoryId);
    const savedMeta = await api.saveProjectMeta({
      ...project.meta,
      categories: updatedCats,
    });
    setProject((prev) => (prev ? { ...prev, meta: savedMeta } : prev));
    if (selectedCategory === categoryId) setSelectedCategory("all");
    setCategoryModalTarget(null);
  };

  const handleSavePresets = async (presets: ExportPreset[]) => {
    const saved = await api.saveExportPresets(presets);
    setProject((prev) => (prev ? { ...prev, export_presets: saved } : prev));
  };

  const handleSaveTemplate = async (template: ExportTemplate) => {
    const all = await api.saveExportTemplate(template);
    setProject((prev) => (prev ? { ...prev, templates: all } : prev));
  };

  const handleDeleteTemplate = async (templateId: string, scope: string) => {
    const all = await api.deleteExportTemplate(templateId, scope);
    setProject((prev) => (prev ? { ...prev, templates: all } : prev));
  };

  const continuityWarningsCount = useMemo(() => {
    if (!project) return 0;
    return computeProjectContinuity(
      project.entries,
      project.links,
      project.calendars
    ).filter((c) => c.status !== "ok").length;
  }, [project]);

  const catMap = useMemo(() => {
    const m = new Map<string, CategoryDef>();
    for (const c of project?.meta.categories ?? []) m.set(c.id, c);
    return m;
  }, [project?.meta.categories]);

  const filteredEntries = useMemo(() => {
    if (!project) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = project.entries.filter((e) => {
      if (selectedCategory !== "all" && e.category !== selectedCategory) {
        return false;
      }
      if (tierFilter !== "all" && (e.character_tier ?? "") !== tierFilter) {
        return false;
      }
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.summary.toLowerCase().includes(q) ||
        e.body.toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q)) ||
        e.custom_fields.some(
          (cf) =>
            cf.key.toLowerCase().includes(q) ||
            cf.value.toLowerCase().includes(q)
        )
      );
    });

    const mult = sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "title":
          cmp = a.title.localeCompare(b.title);
          break;
        case "category":
          cmp = (catMap.get(a.category)?.name ?? a.category).localeCompare(
            catMap.get(b.category)?.name ?? b.category
          );
          break;
        case "tier": {
          const ra = a.character_tier ? TIER_RANK[a.character_tier] ?? 9 : 9;
          const rb = b.character_tier ? TIER_RANK[b.character_tier] ?? 9 : 9;
          cmp = ra - rb || a.title.localeCompare(b.title);
          break;
        }
        case "date":
          cmp = compareEntryDates(a, b);
          break;
        case "updated":
        default:
          cmp = a.updated_at.localeCompare(b.updated_at);
          break;
      }
      return cmp * mult;
    });
    return list;
  }, [project, selectedCategory, tierFilter, searchQuery, sortField, sortDir, catMap]);

  const activeEntry = useMemo(
    () => project?.entries.find((e) => e.id === selectedEntryId) ?? null,
    [project?.entries, selectedEntryId]
  );

  if (loadingInit) {
    return (
      <div className="h-screen w-screen bg-zinc-950 flex items-center justify-center text-zinc-400 text-sm">
        Loading portable Story Bible environment...
      </div>
    );
  }

  if (!project) {
    return (
      <ProjectHub
        portableRoot={portableRoot}
        projects={projects}
        activeProjectPath={null}
        onOpenProject={handleOpenProject}
        onCreateProject={handleCreateProject}
      />
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Top Application Bar */}
      <header className="h-13 px-4 border-b border-zinc-800 bg-zinc-900/90 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => {
              void refreshProjectsList();
              setShowProjectHub(true);
            }}
            className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg hover:bg-zinc-800 transition text-left min-w-0"
            title="Switch or Create Story Bible Project"
          >
            <div className="w-7 h-7 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 shrink-0">
              <BookMarked className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-zinc-100 truncate leading-tight">
                {project.meta.title}
              </div>
              <div className="text-[10px] text-zinc-500 truncate">
                {project.entries.length} entries · {project.links.length} links
              </div>
            </div>
            <FolderKanban className="w-3.5 h-3.5 text-zinc-500 ml-1 shrink-0" />
          </button>
        </div>

        {/* Workspace Mode Tabs */}
        <nav className="flex items-center gap-1 bg-zinc-950/80 p-1 rounded-xl border border-zinc-800">
          <button
            onClick={() => setActiveTab("entries")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeTab === "entries"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Entries
          </button>
          <button
            onClick={() => setActiveTab("timeline")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeTab === "timeline"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            Timeline & Continuity
            {continuityWarningsCount > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] flex items-center gap-0.5">
                <AlertTriangle className="w-2.5 h-2.5" />
                {continuityWarningsCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab("calendars")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeTab === "calendars"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Calendars
          </button>
          <button
            onClick={() => setActiveTab("export")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
              activeTab === "export"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Export & Templates
          </button>
        </nav>

        <button
          onClick={() => void handleCreateEntry()}
          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 transition"
        >
          <Plus className="w-3.5 h-3.5" /> New Entry
        </button>
      </header>

      {/* Main Workspace Area */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === "entries" && (
          <div className="flex h-full overflow-hidden">
            {/* Column 1: Categories Sidebar */}
            <aside className="w-56 border-r border-zinc-800 bg-zinc-900/50 flex flex-col shrink-0">
              <div className="p-3 border-b border-zinc-800/80 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Categories
                </span>
                <button
                  onClick={() => setCategoryModalTarget("new")}
                  className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-indigo-300"
                  title="Create Custom Category"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
                <button
                  onClick={() => setSelectedCategory("all")}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition ${
                    selectedCategory === "all"
                      ? "bg-indigo-600/20 text-indigo-200 border border-indigo-500/40"
                      : "text-zinc-300 hover:bg-zinc-800/70"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-indigo-400" />
                    All Entries
                  </span>
                  <span className="text-[11px] text-zinc-500">
                    {project.entries.length}
                  </span>
                </button>

                {project.meta.categories.map((cat) => {
                  const active = selectedCategory === cat.id;
                  const count = project.entries.filter(
                    (e) => e.category === cat.id
                  ).length;
                  return (
                    <div
                      key={cat.id}
                      className={`group flex items-center rounded-lg transition ${
                        active
                          ? "bg-zinc-800/90 text-zinc-100"
                          : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                      }`}
                    >
                      <button
                        onClick={() => setSelectedCategory(cat.id)}
                        className="flex-1 flex items-center justify-between px-2.5 py-2 text-xs font-medium min-w-0"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span style={{ color: cat.color }}>
                            {renderCategoryIcon(cat.icon, "w-3.5 h-3.5")}
                          </span>
                          <span className="truncate">{cat.name}</span>
                        </span>
                        <span className="text-[11px] text-zinc-500 ml-1">
                          {count}
                        </span>
                      </button>
                      <button
                        onClick={() => setCategoryModalTarget(cat)}
                        className="opacity-0 group-hover:opacity-100 p-1.5 text-zinc-500 hover:text-zinc-200 transition"
                        title="Edit Category"
                      >
                        <Settings2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Character Tier Quick Filter */}
              <div className="p-3 border-t border-zinc-800 space-y-1.5">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Character Tier Filter
                </span>
                <div className="grid grid-cols-2 gap-1">
                  {["all", "Main", "Secondary", "Peripheral"].map((t) => (
                    <button
                      key={t}
                      onClick={() => setTierFilter(t)}
                      className={`px-2 py-1 rounded text-[11px] font-medium transition ${
                        tierFilter === t
                          ? "bg-indigo-600 text-white"
                          : "bg-zinc-950 text-zinc-400 hover:text-zinc-200 border border-zinc-800"
                      }`}
                    >
                      {t === "all" ? "All Tiers" : t}
                    </button>
                  ))}
                </div>
              </div>
            </aside>

            {/* Column 2: Searchable & Sortable Entry List */}
            <section className="w-80 border-r border-zinc-800 bg-zinc-900/25 flex flex-col shrink-0">
              <div className="p-3 border-b border-zinc-800 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Instant search title, tags, notes..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={sortField}
                    onChange={(e) => setSortField(e.target.value as SortField)}
                    className="flex-1 px-2 py-1 text-[11px] rounded-md bg-zinc-950 border border-zinc-800 text-zinc-300"
                  >
                    <option value="updated">Sort: Last Updated</option>
                    <option value="title">Sort: Title</option>
                    <option value="category">Sort: Category</option>
                    <option value="tier">Sort: Character Tier</option>
                    <option value="date">Sort: Date</option>
                  </select>
                  <button
                    onClick={() =>
                      setSortDir((d) => (d === "asc" ? "desc" : "asc"))
                    }
                    className="p-1.5 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-400 hover:text-zinc-100"
                    title={`Direction: ${sortDir.toUpperCase()}`}
                  >
                    {sortDir === "asc" ? (
                      <ArrowDownAZ className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowUpAZ className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/60">
                {filteredEntries.map((item) => {
                  const cat = catMap.get(item.category);
                  const active = item.id === selectedEntryId;
                  const formattedDate = formatEntryDate(item, project.calendars);
                  return (
                    <button
                      key={item.id}
                      onClick={() => setSelectedEntryId(item.id)}
                      className={`w-full text-left p-3.5 transition ${
                        active
                          ? "bg-indigo-950/40 border-l-2 border-l-indigo-500"
                          : "hover:bg-zinc-900/70"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-zinc-100 truncate">
                          {item.title}
                        </span>
                        {item.character_tier && (
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                              item.character_tier === "Main"
                                ? "bg-indigo-500/20 text-indigo-300"
                                : item.character_tier === "Secondary"
                                ? "bg-sky-500/20 text-sky-300"
                                : "bg-zinc-800 text-zinc-400"
                            }`}
                          >
                            {item.character_tier}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-1 text-[11px] text-zinc-500">
                        {cat && (
                          <span style={{ color: cat.color }}>{cat.name}</span>
                        )}
                        {formattedDate && (
                          <>
                            <span>·</span>
                            <span className="text-amber-300/90 truncate">
                              {formattedDate}
                            </span>
                          </>
                        )}
                      </div>

                      {item.summary && (
                        <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2">
                          {item.summary}
                        </p>
                      )}
                    </button>
                  );
                })}

                {filteredEntries.length === 0 && (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-xs text-zinc-500">
                      No entries match the current filter.
                    </p>
                    <button
                      onClick={() => void handleCreateEntry()}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Create Entry
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Column 3: Active Entry Editor */}
            <div className="flex-1 min-w-0 h-full overflow-hidden">
              {activeEntry ? (
                <EntryEditor
                  projectPath={project.path}
                  entry={activeEntry}
                  allEntries={project.entries}
                  categories={project.meta.categories}
                  calendars={project.calendars}
                  links={project.links}
                  onSaveEntry={handleSaveEntry}
                  onDeleteEntry={handleDeleteEntry}
                  onSaveLinks={handleSaveLinks}
                  onNavigateEntry={(id) => {
                    setSelectedEntryId(id);
                    setActiveTab("entries");
                  }}
                />
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-8">
                  <BookMarked className="w-12 h-12 text-zinc-700 mb-3" />
                  <h2 className="text-base font-semibold text-zinc-300">
                    Select or Create an Entry
                  </h2>
                  <p className="text-xs text-zinc-500 mt-1 max-w-sm">
                    Build your world with Markdown entries, flexible custom fields, media galleries, typed bidirectional links, and opt-in age continuity tracking.
                  </p>
                  <button
                    onClick={() => void handleCreateEntry()}
                    className="mt-4 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Create First Entry
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "timeline" && (
          <TimelineView
            entries={project.entries}
            links={project.links}
            calendars={project.calendars}
            categories={project.meta.categories}
            onSelectEntry={(id) => {
              setSelectedEntryId(id);
              setActiveTab("entries");
            }}
            onCreateEvent={() => void handleCreateEntry("events")}
          />
        )}

        {activeTab === "calendars" && (
          <CalendarManager
            calendars={project.calendars}
            onSaveCalendars={handleSaveCalendars}
          />
        )}

        {activeTab === "export" && (
          <ExportStudio
            projectTitle={project.meta.title}
            categories={project.meta.categories}
            entries={project.entries}
            presets={project.export_presets}
            templates={project.templates}
            onSavePresets={handleSavePresets}
            onSaveTemplate={handleSaveTemplate}
            onDeleteTemplate={handleDeleteTemplate}
          />
        )}
      </main>

      {/* Project Switcher Modal */}
      {showProjectHub && (
        <ProjectHub
          portableRoot={portableRoot}
          projects={projects}
          activeProjectPath={project.path}
          isModal
          onClose={() => setShowProjectHub(false)}
          onOpenProject={handleOpenProject}
          onCreateProject={handleCreateProject}
        />
      )}

      {/* Custom Category Modal */}
      {categoryModalTarget && (
        <CategoryModal
          existing={categoryModalTarget === "new" ? null : categoryModalTarget}
          onSave={(cat) => void handleSaveCategory(cat)}
          onDelete={(id) => void handleDeleteCategory(id)}
          onClose={() => setCategoryModalTarget(null)}
        />
      )}
    </div>
  );
}

export default App;
