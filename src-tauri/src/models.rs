use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct AppConfig {
    pub last_project_path: Option<String>,
    #[serde(default)]
    pub recent_projects: Vec<RecentProject>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentProject {
    pub title: String,
    pub path: String,
    pub last_opened: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectSummary {
    pub title: String,
    pub path: String,
    pub is_internal: bool,
    pub author: String,
    pub description: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CategoryDef {
    pub id: String,
    pub name: String,
    pub color: String,
    pub icon: String,
    #[serde(default)]
    pub built_in: bool,
    #[serde(default)]
    pub default_fields: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectMeta {
    pub title: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub description: String,
    pub created_at: String,
    pub updated_at: String,
    pub categories: Vec<CategoryDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EraDef {
    pub id: String,
    pub name: String,
    pub abbreviation: String,
    pub start_year: Option<i64>,
    pub end_year: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonthDef {
    pub name: String,
    pub days: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimeUnitDef {
    pub name: String,
    #[serde(default)]
    pub plural: String,
    #[serde(default)]
    pub equivalent_text: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalendarDef {
    pub id: String,
    pub name: String,
    /// "gregorian" or "fictional"
    pub kind: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub eras: Vec<EraDef>,
    #[serde(default)]
    pub months: Vec<MonthDef>,
    #[serde(default)]
    pub time_units: Vec<TimeUnitDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct EntryDate {
    pub calendar_id: Option<String>,
    pub era_id: Option<String>,
    pub year: Option<i64>,
    pub month: Option<u32>,
    pub day: Option<u32>,
    #[serde(default)]
    pub display_text: String,
    /// Dedicated manual time-elapsed text box (e.g. "3 days later")
    #[serde(default)]
    pub time_elapsed: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct CharacterLifespan {
    pub calendar_id: Option<String>,
    pub birth_year: Option<i64>,
    pub death_year: Option<i64>,
    #[serde(default)]
    pub birth_display: String,
    #[serde(default)]
    pub death_display: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomField {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaAttachment {
    pub id: String,
    /// Forward-slash relative path inside project folder, e.g. "assets/portrait.png"
    pub path: String,
    pub filename: String,
    /// "image" | "tiff" | "audio" | "video" | "other"
    pub media_type: String,
    #[serde(default)]
    pub caption: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EntryFrontmatter {
    pub id: String,
    pub title: String,
    pub category: String,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub tags: Vec<String>,
    /// "Main" | "Secondary" | "Peripheral"
    pub character_tier: Option<String>,
    pub lifespan: Option<CharacterLifespan>,
    pub date: Option<EntryDate>,
    #[serde(default)]
    pub custom_fields: Vec<CustomField>,
    #[serde(default)]
    pub attachments: Vec<MediaAttachment>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub title: String,
    pub category: String,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub character_tier: Option<String>,
    pub lifespan: Option<CharacterLifespan>,
    pub date: Option<EntryDate>,
    #[serde(default)]
    pub custom_fields: Vec<CustomField>,
    #[serde(default)]
    pub attachments: Vec<MediaAttachment>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub file_path: String,
}

impl Entry {
    pub fn to_frontmatter(&self) -> EntryFrontmatter {
        EntryFrontmatter {
            id: self.id.clone(),
            title: self.title.clone(),
            category: self.category.clone(),
            summary: self.summary.clone(),
            tags: self.tags.clone(),
            character_tier: self.character_tier.clone(),
            lifespan: self.lifespan.clone(),
            date: self.date.clone(),
            custom_fields: self.custom_fields.clone(),
            attachments: self.attachments.clone(),
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
        }
    }

    pub fn from_parts(fm: EntryFrontmatter, body: String, file_path: String) -> Self {
        Self {
            id: fm.id,
            title: fm.title,
            category: fm.category,
            summary: fm.summary,
            tags: fm.tags,
            character_tier: fm.character_tier,
            lifespan: fm.lifespan,
            date: fm.date,
            custom_fields: fm.custom_fields,
            attachments: fm.attachments,
            created_at: fm.created_at,
            updated_at: fm.updated_at,
            body,
            file_path,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinkItem {
    pub id: String,
    pub source_id: String,
    pub target_id: String,
    pub forward_label: String,
    pub reverse_label: String,
    #[serde(default)]
    pub notes: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportPreset {
    pub id: String,
    pub name: String,
    /// "markdown" | "docx" | "xlsx" | "pdf"
    pub format: String,
    pub template_id: String,
    #[serde(default)]
    pub selected_categories: Vec<String>,
    #[serde(default)]
    pub selected_entry_ids: Vec<String>,
    /// "multi_tab" | "flat_table"
    #[serde(default = "default_excel_mode")]
    pub excel_mode: String,
    #[serde(default = "default_true")]
    pub include_images: bool,
    pub updated_at: String,
}

fn default_excel_mode() -> String {
    "multi_tab".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportTemplate {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    /// "builtin" | "global" | "project"
    pub scope: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadedProject {
    pub path: String,
    pub portable_root: String,
    pub meta: ProjectMeta,
    pub calendars: Vec<CalendarDef>,
    pub entries: Vec<Entry>,
    pub links: Vec<LinkItem>,
    pub export_presets: Vec<ExportPreset>,
    pub templates: Vec<ExportTemplate>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportRequest {
    pub format: String,
    pub output_path: String,
    pub template_id: String,
    #[serde(default)]
    pub selection_mode: Option<String>,
    #[serde(default)]
    pub selected_categories: Vec<String>,
    #[serde(default)]
    pub selected_entry_ids: Vec<String>,
    #[serde(default = "default_excel_mode")]
    pub excel_mode: String,
    #[serde(default = "default_true")]
    pub include_images: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportResult {
    pub output_path: String,
    pub format: String,
    pub entry_count: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetCleanupResult {
    pub removed_count: usize,
    pub freed_bytes: u64,
    pub removed_files: Vec<String>,
}

pub fn default_categories() -> Vec<CategoryDef> {
    const DEFAULTS: &[(&str, &str, &str, &str, &[&str])] = &[
        (
            "characters",
            "Characters",
            "#6366f1",
            "users",
            &["Role", "Affiliation", "Species / Ancestry", "Occupation", "Appearance", "Motivation"],
        ),
        ("events", "Events", "#f59e0b", "calendar", &["Location", "Key Outcome", "Catalyst"]),
        ("places", "Places", "#10b981", "map-pin", &["Region", "Climate", "Population", "Government"]),
        ("factions", "Factions", "#ef4444", "shield", &["Leader", "Headquarters", "Ideology", "Resources"]),
        ("items", "Items", "#ec4899", "sword", &["Origin", "Current Owner", "Properties"]),
        ("lore", "Lore", "#8b5cf6", "book-open", &["Domain", "Era of Origin", "Known Myths"]),
        ("plot-arcs", "Plot Arcs", "#06b6d4", "git-branch", &["Act / Book", "Central Conflict", "Resolution Status"]),
    ];
    DEFAULTS
        .iter()
        .map(|(id, name, color, icon, fields)| CategoryDef {
            id: (*id).to_string(),
            name: (*name).to_string(),
            color: (*color).to_string(),
            icon: (*icon).to_string(),
            built_in: true,
            default_fields: fields.iter().map(|s| (*s).to_string()).collect(),
        })
        .collect()
}

pub fn default_gregorian_calendar() -> CalendarDef {
    CalendarDef {
        id: "gregorian".to_string(),
        name: "Gregorian (Real-World)".to_string(),
        kind: "gregorian".to_string(),
        description: "Standard real-world Gregorian calendar supporting any year (negative years for BCE, positive for CE).".to_string(),
        eras: vec![
            EraDef {
                id: "bce".to_string(),
                name: "Before Common Era".to_string(),
                abbreviation: "BCE".to_string(),
                start_year: None,
                end_year: Some(0),
            },
            EraDef {
                id: "ce".to_string(),
                name: "Common Era".to_string(),
                abbreviation: "CE".to_string(),
                start_year: Some(1),
                end_year: None,
            },
        ],
        months: vec![
            MonthDef { name: "January".into(), days: 31 },
            MonthDef { name: "February".into(), days: 28 },
            MonthDef { name: "March".into(), days: 31 },
            MonthDef { name: "April".into(), days: 30 },
            MonthDef { name: "May".into(), days: 31 },
            MonthDef { name: "June".into(), days: 30 },
            MonthDef { name: "July".into(), days: 31 },
            MonthDef { name: "August".into(), days: 31 },
            MonthDef { name: "September".into(), days: 30 },
            MonthDef { name: "October".into(), days: 31 },
            MonthDef { name: "November".into(), days: 30 },
            MonthDef { name: "December".into(), days: 31 },
        ],
        time_units: vec![
            TimeUnitDef {
                name: "Day".into(),
                plural: "Days".into(),
                equivalent_text: "24 hours".into(),
                notes: "Standard solar day".into(),
            },
            TimeUnitDef {
                name: "Week".into(),
                plural: "Weeks".into(),
                equivalent_text: "7 days".into(),
                notes: "".into(),
            },
            TimeUnitDef {
                name: "Year".into(),
                plural: "Years".into(),
                equivalent_text: "365 days (366 leap)".into(),
                notes: "".into(),
            },
        ],
    }
}
