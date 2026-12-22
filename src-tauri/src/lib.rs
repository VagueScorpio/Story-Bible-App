pub mod export;
pub mod models;
pub mod portable;
pub mod storage;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::State;

use crate::models::{
    AppConfig, CalendarDef, Entry, ExportPreset, ExportRequest, ExportResult, ExportTemplate,
    LinkItem, LoadedProject, MediaAttachment, ProjectMeta, ProjectSummary,
};

#[derive(Default)]
pub struct AppState {
    pub active_project_path: Mutex<Option<PathBuf>>,
}

fn get_active_project_path(state: &State<'_, AppState>) -> Result<PathBuf, String> {
    let guard = state
        .active_project_path
        .lock()
        .map_err(|_| "Failed to lock application state".to_string())?;
    guard
        .clone()
        .ok_or_else(|| "No active project is currently loaded.".to_string())
}

#[tauri::command]
fn get_portable_info() -> Result<(String, AppConfig), String> {
    let root = portable::to_forward_slash(&portable::portable_root_dir());
    let cfg = portable::load_app_config();
    Ok((root, cfg))
}

#[tauri::command]
fn list_projects() -> Result<Vec<ProjectSummary>, String> {
    storage::list_available_projects()
}

#[tauri::command]
fn create_project(
    state: State<'_, AppState>,
    title: String,
    author: String,
    description: String,
    custom_parent_dir: Option<String>,
) -> Result<LoadedProject, String> {
    let loaded = storage::create_project(
        &title,
        &author,
        &description,
        custom_parent_dir.as_deref(),
    )?;
    if let Ok(mut guard) = state.active_project_path.lock() {
        *guard = Some(PathBuf::from(&loaded.path));
    }
    Ok(loaded)
}

#[tauri::command]
fn open_project(state: State<'_, AppState>, project_path: String) -> Result<LoadedProject, String> {
    let path = PathBuf::from(&project_path);
    if !path.exists() {
        return Err(format!("Project folder does not exist: {}", project_path));
    }
    let loaded = storage::load_project(&path)?;
    if let Ok(mut guard) = state.active_project_path.lock() {
        *guard = Some(path);
    }
    Ok(loaded)
}

#[tauri::command]
fn close_project(state: State<'_, AppState>) -> Result<(), String> {
    if let Ok(mut guard) = state.active_project_path.lock() {
        *guard = None;
    }
    Ok(())
}

#[tauri::command]
fn save_project_meta(state: State<'_, AppState>, meta: ProjectMeta) -> Result<ProjectMeta, String> {
    let project_path = get_active_project_path(&state)?;
    storage::write_project_meta(&project_path, &meta)?;
    storage::read_project_meta(&project_path)
}

#[tauri::command]
fn save_entry(state: State<'_, AppState>, entry: Entry) -> Result<Entry, String> {
    let project_path = get_active_project_path(&state)?;
    storage::save_entry(&project_path, entry)
}

#[tauri::command]
fn delete_entry(state: State<'_, AppState>, entry_id: String) -> Result<(), String> {
    let project_path = get_active_project_path(&state)?;
    storage::delete_entry(&project_path, &entry_id)
}

#[tauri::command]
fn save_links(state: State<'_, AppState>, links: Vec<LinkItem>) -> Result<Vec<LinkItem>, String> {
    let project_path = get_active_project_path(&state)?;
    storage::write_links(&project_path, &links)?;
    Ok(links)
}

#[tauri::command]
fn save_calendars(
    state: State<'_, AppState>,
    calendars: Vec<CalendarDef>,
) -> Result<Vec<CalendarDef>, String> {
    let project_path = get_active_project_path(&state)?;
    storage::write_calendars(&project_path, &calendars)?;
    Ok(calendars)
}

#[tauri::command]
fn import_media_asset(
    state: State<'_, AppState>,
    source_file: String,
) -> Result<MediaAttachment, String> {
    let project_path = get_active_project_path(&state)?;
    storage::import_media_asset(&project_path, &source_file)
}

#[tauri::command]
fn decode_tiff_preview(
    state: State<'_, AppState>,
    relative_asset_path: String,
    max_dimension: Option<u32>,
) -> Result<String, String> {
    let project_path = get_active_project_path(&state)?;
    storage::decode_tiff_to_base64_png(&project_path, &relative_asset_path, max_dimension)
}

#[tauri::command]
fn save_export_presets(
    state: State<'_, AppState>,
    presets: Vec<ExportPreset>,
) -> Result<Vec<ExportPreset>, String> {
    let project_path = get_active_project_path(&state)?;
    storage::write_export_presets(&project_path, &presets)?;
    Ok(presets)
}

#[tauri::command]
fn save_export_template(
    state: State<'_, AppState>,
    template: ExportTemplate,
) -> Result<Vec<ExportTemplate>, String> {
    let project_path = get_active_project_path(&state)?;
    storage::save_template(&project_path, &template)?;
    Ok(storage::load_all_templates(&project_path))
}

#[tauri::command]
fn delete_export_template(
    state: State<'_, AppState>,
    template_id: String,
    scope: String,
) -> Result<Vec<ExportTemplate>, String> {
    let project_path = get_active_project_path(&state)?;
    storage::delete_template(&project_path, &template_id, &scope)?;
    Ok(storage::load_all_templates(&project_path))
}

#[tauri::command]
fn preview_export_template(
    state: State<'_, AppState>,
    template_body: String,
    selected_categories: Vec<String>,
    selected_entry_ids: Vec<String>,
) -> Result<String, String> {
    let project_path = get_active_project_path(&state)?;
    export::preview_template(
        &project_path,
        &template_body,
        &selected_categories,
        &selected_entry_ids,
    )
}

#[tauri::command]
fn render_print_html(
    state: State<'_, AppState>,
    template_id: String,
    selected_categories: Vec<String>,
    selected_entry_ids: Vec<String>,
    include_images: bool,
) -> Result<String, String> {
    let project_path = get_active_project_path(&state)?;
    export::render_print_html(
        &project_path,
        &template_id,
        &selected_categories,
        &selected_entry_ids,
        include_images,
    )
}

#[tauri::command]
fn run_export(state: State<'_, AppState>, request: ExportRequest) -> Result<ExportResult, String> {
    let project_path = get_active_project_path(&state)?;
    export::run_export(&project_path, &request)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_portable_info,
            list_projects,
            create_project,
            open_project,
            close_project,
            save_project_meta,
            save_entry,
            delete_entry,
            save_links,
            save_calendars,
            import_media_asset,
            decode_tiff_preview,
            save_export_presets,
            save_export_template,
            delete_export_template,
            preview_export_template,
            render_print_html,
            run_export,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{CharacterLifespan, CustomField, EntryDate, MediaAttachment};
    use image::{ImageFormat, Rgba, RgbaImage};
    use std::fs;

    #[test]
    fn test_storage_tiff_and_multi_format_exports() {
        let tmp = std::env::temp_dir().join(format!("story_bible_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();

        let proj_dir = tmp.join("The Ashen Crown");
        storage::ensure_project_structure(&proj_dir, None).unwrap();

        // Create a real TIFF file inside assets/ and test on-the-fly base64 PNG preview
        let tiff_path = proj_dir.join("assets").join("sigil.tiff");
        let img = RgbaImage::from_pixel(32, 32, Rgba([99, 102, 241, 255]));
        img.save_with_format(&tiff_path, ImageFormat::Tiff).unwrap();

        let preview = storage::decode_tiff_to_base64_png(&proj_dir, "assets/sigil.tiff", Some(256)).unwrap();
        assert!(preview.starts_with("data:image/png;base64,"));

        // Save Character & Event entries
        let now = chrono::Utc::now().to_rfc3339();
        let char_entry = storage::save_entry(
            &proj_dir,
            Entry {
                id: "aria-valen".into(),
                title: "Aria Valen".into(),
                category: "characters".into(),
                summary: "Exiled archivist of the Sun Citadel".into(),
                tags: vec!["protagonist".into()],
                character_tier: Some("Main".into()),
                lifespan: Some(CharacterLifespan {
                    calendar_id: Some("gregorian".into()),
                    birth_year: Some(1990),
                    death_year: Some(2040),
                    birth_display: "1990 CE".into(),
                    death_display: "2040 CE".into(),
                }),
                date: None,
                custom_fields: vec![CustomField {
                    key: "Role".into(),
                    value: "Archivist".into(),
                }],
                attachments: vec![MediaAttachment {
                    id: "att1".into(),
                    path: "assets/sigil.tiff".into(),
                    filename: "sigil.tiff".into(),
                    media_type: "tiff".into(),
                    caption: "House Sigil".into(),
                }],
                created_at: now.clone(),
                updated_at: now.clone(),
                body: "## Backstory\nTrained in the vaulted archives.\n- Sharp memory\n- Carries the bronze key".into(),
                file_path: String::new(),
            },
        )
        .unwrap();
        assert_eq!(char_entry.file_path, "entries/characters/aria-valen.md");

        let ev_entry = storage::save_entry(
            &proj_dir,
            Entry {
                id: "fall-of-spire".into(),
                title: "Fall of the Spire".into(),
                category: "events".into(),
                summary: "The library collapses during the eclipse".into(),
                tags: vec!["climax".into()],
                character_tier: None,
                lifespan: None,
                date: Some(EntryDate {
                    calendar_id: Some("gregorian".into()),
                    era_id: Some("ce".into()),
                    year: Some(2020),
                    month: Some(10),
                    day: Some(14),
                    display_text: "October 14, 2020 CE".into(),
                    time_elapsed: "3 days later".into(),
                }),
                custom_fields: vec![],
                attachments: vec![],
                created_at: now.clone(),
                updated_at: now,
                body: "The upper archive shattered at dusk.".into(),
                file_path: String::new(),
            },
        )
        .unwrap();

        storage::write_links(
            &proj_dir,
            &[LinkItem {
                id: "l1".into(),
                source_id: char_entry.id.clone(),
                target_id: ev_entry.id.clone(),
                forward_label: "Witnessed".into(),
                reverse_label: "Witnessed by".into(),
                notes: "Escaped through the aqueduct".into(),
            }],
        )
        .unwrap();

        // Reload and verify LF-normalized Markdown round-trip
        let reloaded = storage::load_all_entries(&proj_dir).unwrap();
        assert_eq!(reloaded.len(), 2);

        // Test all 4 export formats + both XLSX modes
        let out_dir = tmp.join("exports");
        for (fmt, fname, mode) in [
            ("markdown", "bible.md", "multi_tab"),
            ("docx", "bible.docx", "multi_tab"),
            ("xlsx", "bible_multi.xlsx", "multi_tab"),
            ("xlsx", "bible_flat.xlsx", "flat_table"),
            ("pdf", "bible.pdf", "multi_tab"),
        ] {
            let out_path = out_dir.join(fname);
            let res = export::run_export(
                &proj_dir,
                &ExportRequest {
                    format: fmt.into(),
                    output_path: out_path.to_string_lossy().to_string(),
                    template_id: "full-story-bible".into(),
                    selected_categories: vec![],
                    selected_entry_ids: vec![],
                    excel_mode: mode.into(),
                    include_images: true,
                },
            )
            .unwrap();
            assert_eq!(res.entry_count, 2);
            let bytes = fs::read(&out_path).unwrap();
            assert!(!bytes.is_empty());
            if fmt == "pdf" {
                assert!(bytes.starts_with(b"%PDF-1.4"));
            }
            if fmt == "markdown" {
                let text = String::from_utf8(bytes).unwrap();
                assert!(text.contains("Aria Valen"));
                assert!(text.contains("Age 30"));
                assert!(!text.contains('\r'));
            }
        }

        let _ = fs::remove_dir_all(&tmp);
    }
}
