import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import type {
  AppConfig,
  AssetCleanupResult,
  CalendarDef,
  Entry,
  ExportPreset,
  ExportRequest,
  ExportResult,
  ExportTemplate,
  LinkItem,
  LoadedProject,
  MediaAttachment,
  ProjectMeta,
  ProjectSummary,
} from "./types";

export const api = {
  getPortableInfo: () => invoke<[string, AppConfig]>("get_portable_info"),
  getBootstrapWarning: () => invoke<string | null>("get_bootstrap_warning"),
  listProjects: () => invoke<ProjectSummary[]>("list_projects"),
  createProject: (params: {
    title: string;
    author: string;
    description: string;
    customParentDir?: string | null;
  }) =>
    invoke<LoadedProject>("create_project", {
      title: params.title,
      author: params.author,
      description: params.description,
      customParentDir: params.customParentDir ?? null,
    }),
  openProject: (projectPath: string) =>
    invoke<LoadedProject>("open_project", { projectPath }),

  saveProjectMeta: (meta: ProjectMeta) =>
    invoke<ProjectMeta>("save_project_meta", { meta }),
  saveEntry: (entry: Entry) => invoke<Entry>("save_entry", { entry }),
  deleteEntry: (entryId: string) => invoke<void>("delete_entry", { entryId }),
  saveLinks: (links: LinkItem[]) => invoke<LinkItem[]>("save_links", { links }),
  saveCalendars: (calendars: CalendarDef[]) =>
    invoke<CalendarDef[]>("save_calendars", { calendars }),

  importMediaAsset: (sourceFile: string) =>
    invoke<MediaAttachment>("import_media_asset", { sourceFile }),
  decodeTiffPreview: (relativeAssetPath: string, maxDimension = 960) =>
    invoke<string>("decode_tiff_preview", {
      relativeAssetPath,
      maxDimension,
    }),
  cleanupUnusedAssets: () =>
    invoke<AssetCleanupResult>("cleanup_unused_assets"),

  saveExportPresets: (presets: ExportPreset[]) =>
    invoke<ExportPreset[]>("save_export_presets", { presets }),
  saveExportTemplate: (template: ExportTemplate) =>
    invoke<ExportTemplate[]>("save_export_template", { template }),
  deleteExportTemplate: (templateId: string, scope: string) =>
    invoke<ExportTemplate[]>("delete_export_template", { templateId, scope }),
  previewExportTemplate: (params: {
    templateBody: string;
    selectionMode?: string;
    selectedCategories: string[];
    selectedEntryIds: string[];
  }) =>
    invoke<string>("preview_export_template", {
      templateBody: params.templateBody,
      selectionMode: params.selectionMode ?? null,
      selectedCategories: params.selectedCategories,
      selectedEntryIds: params.selectedEntryIds,
    }),
  renderPrintHtml: (params: {
    templateId: string;
    selectionMode?: string;
    selectedCategories: string[];
    selectedEntryIds: string[];
    includeImages: boolean;
  }) =>
    invoke<string>("render_print_html", {
      templateId: params.templateId,
      selectionMode: params.selectionMode ?? null,
      selectedCategories: params.selectedCategories,
      selectedEntryIds: params.selectedEntryIds,
      includeImages: params.includeImages,
    }),
  runExport: (request: ExportRequest) =>
    invoke<ExportResult>("run_export", { request }),

  confirmDialog: async (
    message: string,
    title = "Story Bible"
  ): Promise<boolean> => {
    try {
      return await ask(message, { title, kind: "warning" });
    } catch {
      return window.confirm(message);
    }
  },

  pickFolder: async (title: string): Promise<string | null> => {
    const selected = await open({
      directory: true,
      multiple: false,
      title,
    });
    return typeof selected === "string" ? selected : null;
  },

  pickMediaFiles: async (): Promise<string[]> => {
    const selected = await open({
      multiple: true,
      title: "Attach Media Assets",
      filters: [
        {
          name: "Supported Media",
          extensions: [
            "jpg",
            "jpeg",
            "png",
            "tiff",
            "tif",
            "gif",
            "webp",
            "avif",
            "bmp",
            "svg",
            "mp4",
            "webm",
            "mov",
            "mp3",
            "wav",
            "ogg",
            "flac",
            "m4a",
          ],
        },
        { name: "All Files", extensions: ["*"] },
      ],
    });
    if (!selected) return [];
    return Array.isArray(selected) ? selected : [selected];
  },

  pickExportOutput: async (
    defaultName: string,
    ext: string,
    filterLabel: string
  ): Promise<string | null> => {
    const chosen = await save({
      title: `Save ${filterLabel}`,
      defaultPath: `${defaultName}.${ext}`,
      filters: [{ name: filterLabel, extensions: [ext] }],
    });
    return chosen ?? null;
  },

  assetUrl: (projectPath: string, relativePath: string): string => {
    const cleanProject = projectPath.replace(/\\/g, "/").replace(/\/+$/, "");
    const cleanRel = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
    return convertFileSrc(`${cleanProject}/${cleanRel}`);
  },
};
