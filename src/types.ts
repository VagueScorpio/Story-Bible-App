export interface RecentProject {
  title: string;
  path: string;
  last_opened: string;
}

export interface AppConfig {
  last_project_path: string | null;
  recent_projects: RecentProject[];
}

export interface ProjectSummary {
  title: string;
  path: string;
  is_internal: boolean;
  author: string;
  description: string;
  updated_at: string;
}

export interface CategoryDef {
  id: string;
  name: string;
  color: string;
  icon: string;
  built_in: boolean;
  default_fields: string[];
}

export interface ProjectMeta {
  title: string;
  author: string;
  description: string;
  created_at: string;
  updated_at: string;
  categories: CategoryDef[];
}

export interface EraDef {
  id: string;
  name: string;
  abbreviation: string;
  start_year: number | null;
  end_year: number | null;
}

export interface MonthDef {
  name: string;
  days: number;
}

export interface TimeUnitDef {
  name: string;
  plural: string;
  equivalent_text: string;
  notes: string;
}

export interface CalendarDef {
  id: string;
  name: string;
  kind: "gregorian" | "fictional" | string;
  description: string;
  eras: EraDef[];
  months: MonthDef[];
  time_units: TimeUnitDef[];
}

export type CharacterTier = "Main" | "Secondary" | "Peripheral";

export interface EntryDate {
  calendar_id: string | null;
  era_id: string | null;
  year: number | null;
  month: number | null;
  day: number | null;
  display_text: string;
  time_elapsed: string;
}

export interface CharacterLifespan {
  calendar_id: string | null;
  birth_year: number | null;
  death_year: number | null;
  birth_display: string;
  death_display: string;
}

export interface CustomField {
  key: string;
  value: string;
}

export interface MediaAttachment {
  id: string;
  path: string;
  filename: string;
  media_type: "image" | "tiff" | "audio" | "video" | "other" | string;
  caption: string;
}

export interface Entry {
  id: string;
  title: string;
  category: string;
  summary: string;
  tags: string[];
  character_tier: CharacterTier | null;
  lifespan: CharacterLifespan | null;
  date: EntryDate | null;
  custom_fields: CustomField[];
  attachments: MediaAttachment[];
  created_at: string;
  updated_at: string;
  body: string;
  file_path: string;
}

export interface LinkItem {
  id: string;
  source_id: string;
  target_id: string;
  forward_label: string;
  reverse_label: string;
  notes: string;
}

export interface ExportPreset {
  id: string;
  name: string;
  format: "markdown" | "docx" | "xlsx" | "pdf" | string;
  template_id: string;
  selected_categories: string[];
  selected_entry_ids: string[];
  excel_mode: "multi_tab" | "flat_table" | string;
  include_images: boolean;
  updated_at: string;
}

export interface ExportTemplate {
  id: string;
  name: string;
  description: string;
  scope: "builtin" | "global" | "project" | string;
  body: string;
}

export interface LoadedProject {
  path: string;
  portable_root: string;
  meta: ProjectMeta;
  calendars: CalendarDef[];
  entries: Entry[];
  links: LinkItem[];
  export_presets: ExportPreset[];
  templates: ExportTemplate[];
}

export interface ExportRequest {
  format: string;
  output_path: string;
  template_id: string;
  selection_mode?: "categories" | "entries" | "all";
  selected_categories: string[];
  selected_entry_ids: string[];
  excel_mode: string;
  include_images: boolean;
}

export interface ExportResult {
  output_path: string;
  format: string;
  entry_count: number;
  message: string;
}

export interface AssetCleanupResult {
  removed_count: number;
  freed_bytes: number;
  removed_files: string[];
}

export type SortField = "title" | "category" | "tier" | "date" | "updated";
export type SortDirection = "asc" | "desc";
export type WorkspaceTab = "entries" | "timeline" | "calendars" | "export";

export interface ContinuityRecord {
  characterId: string;
  characterTitle: string;
  eventId: string;
  eventTitle: string;
  calendarId: string;
  calendarName: string;
  eventYear: number;
  birthYear: number;
  deathYear: number | null;
  age: number;
  status: "ok" | "before_birth" | "after_death";
  warningMessage: string | null;
}
