use std::fs;
use std::io::Cursor;
use std::path::{Component, Path, PathBuf};

use base64::Engine;
use image::ImageFormat;

use crate::export::builtin_templates;
use crate::models::{
    default_categories, default_gregorian_calendar, AssetCleanupResult, CalendarDef, Entry,
    EntryFrontmatter, ExportPreset, ExportTemplate, LinkItem, LoadedProject, MediaAttachment,
    ProjectMeta, ProjectSummary,
};
use crate::portable::{
    global_templates_dir, load_app_config, portable_root_dir, projects_dir, record_recent_project,
    to_forward_slash, write_text_lf,
};

const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub fn sanitize_folder_name(title: &str) -> String {
    let cleaned: String = title
        .trim()
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned
        .trim_matches(|c: char| c.is_whitespace() || c == '.')
        .to_string();
    if trimmed.is_empty() {
        return "Untitled Project".to_string();
    }
    let stem = trimmed.split('.').next().unwrap_or(&trimmed).to_uppercase();
    if WINDOWS_RESERVED_NAMES.contains(&stem.as_str()) {
        format!("{}_project", trimmed)
    } else {
        trimmed
    }
}

pub fn slugify(input: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in input.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    let out = out.trim_matches('-').to_string();
    if out.is_empty() {
        "item".to_string()
    } else {
        out
    }
}

/// Safely resolve a relative subpath strictly contained within `project_path`.
/// Rejects absolute paths, drive prefixes, parent directory traversals (`..`), and symlinks escaping the project root.
pub fn resolve_safe_project_subpath(
    project_path: &Path,
    rel_path: &str,
    required_prefix: Option<&str>,
) -> Result<PathBuf, String> {
    let normalized = rel_path.replace('\\', "/");
    if normalized.is_empty() || normalized.starts_with('/') {
        return Err(format!("Invalid relative path: {}", rel_path));
    }

    if let Some(prefix) = required_prefix
        && !normalized.starts_with(prefix)
    {
        return Err(format!(
            "Path must stay inside {}: {}",
            prefix, rel_path
        ));
    }

    let rel = Path::new(&normalized);
    if rel.is_absolute() {
        return Err(format!("Absolute path not permitted: {}", rel_path));
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(_) => {}
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Path traversal not permitted: {}", rel_path));
            }
        }
    }

    let candidate = project_path.join(rel);
    if candidate.exists() {
        let canon_root = fs::canonicalize(project_path)
            .map_err(|e| format!("Failed to canonicalize project directory: {}", e))?;
        let canon_target = fs::canonicalize(&candidate)
            .map_err(|e| format!("Failed to canonicalize target path: {}", e))?;
        if !canon_target.starts_with(&canon_root) {
            return Err(format!(
                "Path escapes project directory: {}",
                rel_path
            ));
        }
        return Ok(canon_target);
    }

    Ok(candidate)
}

pub fn list_available_projects() -> Result<Vec<ProjectSummary>, String> {
    let mut results: Vec<ProjectSummary> = Vec::new();
    let mut seen_paths = std::collections::HashSet::new();

    let internal_root = projects_dir();
    if internal_root.exists()
        && let Ok(read_dir) = fs::read_dir(&internal_root)
    {
        for item in read_dir.flatten() {
            let p = item.path();
            if p.is_dir()
                && p.join("project.json").exists()
                && let Ok(meta) = read_project_meta(&p)
            {
                let norm = to_forward_slash(&p);
                seen_paths.insert(norm.clone());
                results.push(ProjectSummary {
                    title: meta.title,
                    path: norm,
                    is_internal: true,
                    author: meta.author,
                    description: meta.description,
                    updated_at: meta.updated_at,
                });
            }
        }
    }

    let cfg = load_app_config();
    for recent in cfg.recent_projects {
        if seen_paths.contains(&recent.path) {
            continue;
        }
        let p = PathBuf::from(&recent.path);
        if p.is_dir()
            && p.join("project.json").exists()
            && let Ok(meta) = read_project_meta(&p)
        {
            let norm = to_forward_slash(&p);
            seen_paths.insert(norm.clone());
            results.push(ProjectSummary {
                title: meta.title,
                path: norm,
                is_internal: false,
                author: meta.author,
                description: meta.description,
                updated_at: meta.updated_at,
            });
        }
    }

    results.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(results)
}

pub fn create_project(
    title: &str,
    author: &str,
    description: &str,
    custom_parent_dir: Option<&str>,
) -> Result<LoadedProject, String> {
    let folder_name = sanitize_folder_name(title);
    let base_dir = match custom_parent_dir {
        Some(dir) if !dir.trim().is_empty() => PathBuf::from(dir),
        _ => projects_dir(),
    };
    let project_path = base_dir.join(&folder_name);

    if project_path.join("project.json").exists() {
        return Err(format!(
            "A Story Bible project already exists at {}",
            to_forward_slash(&project_path)
        ));
    }

    let now = chrono::Utc::now().to_rfc3339();
    let meta = ProjectMeta {
        title: title.trim().to_string(),
        author: author.trim().to_string(),
        description: description.trim().to_string(),
        created_at: now.clone(),
        updated_at: now,
        categories: default_categories(),
    };

    ensure_project_structure(&project_path, Some(&meta))?;
    load_project(&project_path)
}

pub fn ensure_project_structure(
    project_path: &Path,
    initial_meta: Option<&ProjectMeta>,
) -> Result<(), String> {
    fs::create_dir_all(project_path)
        .map_err(|e| format!("Failed to create project folder: {}", e))?;
    fs::create_dir_all(project_path.join("entries"))
        .map_err(|e| format!("Failed to create entries dir: {}", e))?;
    fs::create_dir_all(project_path.join("assets"))
        .map_err(|e| format!("Failed to create assets dir: {}", e))?;
    fs::create_dir_all(project_path.join("templates"))
        .map_err(|e| format!("Failed to create templates dir: {}", e))?;

    let project_json = project_path.join("project.json");
    if !project_json.exists() {
        let now = chrono::Utc::now().to_rfc3339();
        let fallback_title = project_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Imported Story Bible")
            .to_string();
        let meta = initial_meta.cloned().unwrap_or(ProjectMeta {
            title: fallback_title,
            author: String::new(),
            description: String::new(),
            created_at: now.clone(),
            updated_at: now,
            categories: default_categories(),
        });
        write_project_meta(project_path, &meta)?;
    }

    let calendars_json = project_path.join("calendars.json");
    if !calendars_json.exists() {
        write_calendars(project_path, &[default_gregorian_calendar()])?;
    }

    let links_json = project_path.join("links.json");
    if !links_json.exists() {
        write_links(project_path, &[])?;
    }

    let presets_json = project_path.join("export_presets.json");
    if !presets_json.exists() {
        write_export_presets(project_path, &[])?;
    }

    Ok(())
}

pub fn read_project_meta(project_path: &Path) -> Result<ProjectMeta, String> {
    let raw = fs::read_to_string(project_path.join("project.json"))
        .map_err(|e| format!("Failed to read project.json: {}", e))?;
    serde_json::from_str(&raw).map_err(|e| format!("Failed to parse project.json: {}", e))
}

pub fn write_project_meta(project_path: &Path, meta: &ProjectMeta) -> Result<(), String> {
    let mut updated = meta.clone();
    updated.updated_at = chrono::Utc::now().to_rfc3339();
    let json = serde_json::to_string_pretty(&updated)
        .map_err(|e| format!("Failed to serialize project.json: {}", e))?;
    write_text_lf(&project_path.join("project.json"), &(json + "\n"))
}

pub fn read_calendars(project_path: &Path) -> Result<Vec<CalendarDef>, String> {
    let p = project_path.join("calendars.json");
    if !p.exists() {
        return Ok(vec![default_gregorian_calendar()]);
    }
    let raw = fs::read_to_string(&p).map_err(|e| format!("Failed to read calendars.json: {}", e))?;
    let mut list: Vec<CalendarDef> =
        serde_json::from_str(&raw).map_err(|e| format!("Failed to parse calendars.json: {}", e))?;
    if list.is_empty() {
        list.push(default_gregorian_calendar());
    }
    Ok(list)
}

pub fn write_calendars(project_path: &Path, calendars: &[CalendarDef]) -> Result<(), String> {
    let json = serde_json::to_string_pretty(calendars)
        .map_err(|e| format!("Failed to serialize calendars.json: {}", e))?;
    write_text_lf(&project_path.join("calendars.json"), &(json + "\n"))
}

pub fn read_links(project_path: &Path) -> Result<Vec<LinkItem>, String> {
    let p = project_path.join("links.json");
    if !p.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&p).map_err(|e| format!("Failed to read links.json: {}", e))?;
    serde_json::from_str(&raw).map_err(|e| format!("Failed to parse links.json: {}", e))
}

pub fn write_links(project_path: &Path, links: &[LinkItem]) -> Result<(), String> {
    let json = serde_json::to_string_pretty(links)
        .map_err(|e| format!("Failed to serialize links.json: {}", e))?;
    write_text_lf(&project_path.join("links.json"), &(json + "\n"))
}

pub fn read_export_presets(project_path: &Path) -> Result<Vec<ExportPreset>, String> {
    let p = project_path.join("export_presets.json");
    if !p.exists() {
        return Ok(Vec::new());
    }
    let raw =
        fs::read_to_string(&p).map_err(|e| format!("Failed to read export_presets.json: {}", e))?;
    serde_json::from_str(&raw).map_err(|e| format!("Failed to parse export_presets.json: {}", e))
}

pub fn write_export_presets(project_path: &Path, presets: &[ExportPreset]) -> Result<(), String> {
    let json = serde_json::to_string_pretty(presets)
        .map_err(|e| format!("Failed to serialize export_presets.json: {}", e))?;
    write_text_lf(&project_path.join("export_presets.json"), &(json + "\n"))
}

pub fn is_builtin_template_id(id: &str) -> bool {
    builtin_templates().iter().any(|t| t.id == id)
}

pub fn load_all_templates(project_path: &Path) -> Vec<ExportTemplate> {
    let mut templates = builtin_templates();

    // Load global templates from <portable_root>/data/templates/
    load_templates_from_dir(&global_templates_dir(), "global", &mut templates);
    // Load project-specific templates from <project>/templates/
    load_templates_from_dir(&project_path.join("templates"), "project", &mut templates);

    templates
}

fn load_templates_from_dir(dir: &Path, scope: &str, out: &mut Vec<ExportTemplate>) {
    if !dir.exists() {
        return;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        let mut files: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
        files.sort();
        for path in files {
            if path.extension().and_then(|e| e.to_str()) == Some("json")
                && let Ok(raw) = fs::read_to_string(&path)
                && let Ok(mut tpl) = serde_json::from_str::<ExportTemplate>(&raw)
            {
                // Never allow a custom template file to shadow a built-in template ID
                if is_builtin_template_id(&tpl.id) {
                    continue;
                }
                tpl.scope = scope.to_string();
                if let Some(existing) = out
                    .iter_mut()
                    .find(|t| t.id == tpl.id && t.scope == tpl.scope)
                {
                    *existing = tpl;
                } else {
                    out.push(tpl);
                }
            }
        }
    }
}

pub fn save_template(project_path: &Path, template: &ExportTemplate) -> Result<ExportTemplate, String> {
    let mut tpl = template.clone();
    if tpl.id.trim().is_empty() {
        tpl.id = format!(
            "{}-{}",
            slugify(&tpl.name),
            &uuid::Uuid::new_v4().to_string()[..6]
        );
    } else {
        tpl.id = slugify(&tpl.id);
    }

    if is_builtin_template_id(&tpl.id) {
        tpl.id = format!("{}-custom", tpl.id);
    }

    let target_dir = if tpl.scope == "global" {
        global_templates_dir()
    } else {
        tpl.scope = "project".to_string();
        project_path.join("templates")
    };
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create templates dir: {}", e))?;
    let file_path = target_dir.join(format!("{}.json", tpl.id));
    let json = serde_json::to_string_pretty(&tpl)
        .map_err(|e| format!("Failed to serialize template: {}", e))?;
    write_text_lf(&file_path, &(json + "\n"))?;
    Ok(tpl)
}

pub fn delete_template(project_path: &Path, template_id: &str, scope: &str) -> Result<(), String> {
    if scope == "builtin" || is_builtin_template_id(template_id) {
        return Err("Built-in templates cannot be deleted. Duplicate it to customize.".to_string());
    }
    let dir = if scope == "global" {
        global_templates_dir()
    } else {
        project_path.join("templates")
    };
    let path = dir.join(format!("{}.json", slugify(template_id)));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete template: {}", e))?;
    }
    Ok(())
}

pub fn load_project(project_path: &Path) -> Result<LoadedProject, String> {
    ensure_project_structure(project_path, None)?;
    let meta = read_project_meta(project_path)?;
    let calendars = read_calendars(project_path)?;
    let entries = load_all_entries(project_path)?;
    let links = read_links(project_path)?;
    let export_presets = read_export_presets(project_path)?;
    let templates = load_all_templates(project_path);

    if let Err(err) = record_recent_project(&meta.title, project_path) {
        eprintln!("Warning: could not update recent projects config: {}", err);
    }

    Ok(LoadedProject {
        path: to_forward_slash(project_path),
        portable_root: to_forward_slash(&portable_root_dir()),
        meta,
        calendars,
        entries,
        links,
        export_presets,
        templates,
    })
}

pub fn load_all_entries(project_path: &Path) -> Result<Vec<Entry>, String> {
    let entries_root = project_path.join("entries");
    let mut entries = Vec::new();
    if !entries_root.exists() {
        return Ok(entries);
    }

    collect_markdown_entries(project_path, &entries_root, &mut entries)?;
    entries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(entries)
}

fn collect_markdown_entries(
    project_path: &Path,
    dir: &Path,
    out: &mut Vec<Entry>,
) -> Result<(), String> {
    let rd = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory {}: {}", dir.display(), e))?;
    for item in rd.flatten() {
        let p = item.path();
        if p.is_dir() {
            collect_markdown_entries(project_path, &p, out)?;
        } else if p.extension().and_then(|e| e.to_str()) == Some("md") {
            match parse_entry_file(project_path, &p) {
                Ok(entry) => out.push(entry),
                Err(err) => eprintln!("Skipping malformed entry {}: {}", p.display(), err),
            }
        }
    }
    Ok(())
}

/// Split YAML frontmatter (`---\n...\n---`) cleanly even when the body is empty
/// and the file ends with `---\n` or `---`, or has a UTF-8 BOM.
fn split_yaml_frontmatter(raw: &str) -> Option<(&str, String)> {
    let stripped_bom = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let mut lines = stripped_bom.lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }

    // Track byte offsets line-by-line so YAML slicing is exact
    let after_open = stripped_bom.find('\n')? + 1;
    let rest = &stripped_bom[after_open..];
    let mut offset = 0usize;

    for line in rest.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(['\r', '\n']);
        if trimmed == "---" {
            let yaml_part = &rest[..offset];
            let body_raw = &rest[offset + line.len()..];
            let body = body_raw.trim_start_matches('\n').to_string();
            return Some((yaml_part, body));
        }
        offset += line.len();
    }

    None
}

fn parse_entry_file(project_path: &Path, file_path: &Path) -> Result<Entry, String> {
    let raw = fs::read_to_string(file_path)
        .map_err(|e| format!("Failed to read {}: {}", file_path.display(), e))?;
    let normalized = raw.replace("\r\n", "\n").replace('\r', "\n");

    let rel_path = file_path
        .strip_prefix(project_path)
        .map(to_forward_slash)
        .unwrap_or_else(|_| to_forward_slash(file_path));

    if let Some((yaml_part, body_part)) = split_yaml_frontmatter(&normalized) {
        let mut fm: EntryFrontmatter = serde_yaml_ng::from_str(yaml_part)
            .map_err(|e| format!("YAML frontmatter parse error: {}", e))?;
        for att in &mut fm.attachments {
            att.path = att.path.replace('\\', "/");
        }
        return Ok(Entry::from_parts(fm, body_part, rel_path));
    }

    // Fallback for raw markdown file without frontmatter
    let now = chrono::Utc::now().to_rfc3339();
    let stem = file_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("untitled")
        .to_string();
    let category = file_path
        .parent()
        .and_then(|p| p.file_name())
        .and_then(|s| s.to_str())
        .unwrap_or("lore")
        .to_string();
    Ok(Entry {
        id: stem.clone(),
        title: stem,
        category,
        summary: String::new(),
        tags: Vec::new(),
        character_tier: None,
        lifespan: None,
        date: None,
        custom_fields: Vec::new(),
        attachments: Vec::new(),
        created_at: now.clone(),
        updated_at: now,
        body: normalized,
        file_path: rel_path,
    })
}

pub fn save_entry(project_path: &Path, mut entry: Entry) -> Result<Entry, String> {
    let now = chrono::Utc::now().to_rfc3339();
    if entry.id.trim().is_empty() {
        entry.id = format!(
            "{}-{}",
            slugify(&entry.title),
            &uuid::Uuid::new_v4().to_string()[..8]
        );
    } else {
        entry.id = slugify(&entry.id);
    }
    if entry.created_at.trim().is_empty() {
        entry.created_at = now.clone();
    }
    entry.updated_at = now;

    // Normalize attachment relative paths
    for att in &mut entry.attachments {
        att.path = att.path.replace('\\', "/");
    }

    let cat_slug = slugify(&entry.category);
    let new_rel = format!("entries/{}/{}.md", cat_slug, entry.id);
    let new_abs = resolve_safe_project_subpath(project_path, &new_rel, Some("entries/"))?;

    // Resolve and validate any previous file path BEFORE modifying entry.file_path,
    // but only delete the old file AFTER the new file is safely written!
    let old_to_remove = if !entry.file_path.is_empty() && entry.file_path != new_rel {
        match resolve_safe_project_subpath(project_path, &entry.file_path, Some("entries/")) {
            Ok(old_abs) if old_abs.exists() && old_abs != new_abs => Some(old_abs),
            _ => None,
        }
    } else {
        None
    };

    entry.file_path = new_rel;

    let fm = entry.to_frontmatter();
    let yaml = serde_yaml_ng::to_string(&fm)
        .map_err(|e| format!("Failed to serialize YAML frontmatter: {}", e))?;
    let body_norm = entry.body.replace("\r\n", "\n").replace('\r', "\n");
    let content = format!("---\n{}---\n\n{}", yaml, body_norm);

    write_text_lf(&new_abs, &content)?;

    if let Some(old_abs) = old_to_remove {
        let _ = fs::remove_file(&old_abs);
    }

    Ok(entry)
}

pub fn delete_entry(project_path: &Path, entry_id: &str) -> Result<(), String> {
    let entries = load_all_entries(project_path)?;
    if let Some(entry) = entries.into_iter().find(|e| e.id == entry_id) {
        let abs = resolve_safe_project_subpath(project_path, &entry.file_path, Some("entries/"))?;
        if abs.exists() {
            fs::remove_file(&abs).map_err(|e| format!("Failed to delete entry file: {}", e))?;
        }
    }

    // Also clean up any links referencing this entry
    let mut links = read_links(project_path)?;
    let before = links.len();
    links.retain(|l| l.source_id != entry_id && l.target_id != entry_id);
    if links.len() != before {
        write_links(project_path, &links)?;
    }

    Ok(())
}

pub fn classify_media_type(ext: &str) -> &'static str {
    match ext.to_lowercase().as_str() {
        "tif" | "tiff" => "tiff",
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "avif" | "bmp" | "svg" => "image",
        "mp3" | "wav" | "ogg" | "flac" | "m4a" | "aac" => "audio",
        "mp4" | "webm" | "mov" | "mkv" | "ogv" => "video",
        _ => "other",
    }
}

pub fn import_media_asset(project_path: &Path, source_file: &str) -> Result<MediaAttachment, String> {
    let src = PathBuf::from(source_file);
    if !src.exists() {
        return Err(format!("Source media file not found: {}", source_file));
    }

    let orig_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid filename".to_string())?;
    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("");
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("asset");

    let safe_stem = slugify(stem);
    let short_id = &uuid::Uuid::new_v4().to_string()[..8];
    let dest_filename = if ext.is_empty() {
        format!("{}_{}", safe_stem, short_id)
    } else {
        format!("{}_{}.{}", safe_stem, short_id, ext.to_lowercase())
    };

    let assets_dir = project_path.join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("Failed to create assets dir: {}", e))?;
    let dest_abs = assets_dir.join(&dest_filename);
    fs::copy(&src, &dest_abs)
        .map_err(|e| format!("Failed to copy media asset into project/assets: {}", e))?;

    Ok(MediaAttachment {
        id: uuid::Uuid::new_v4().to_string(),
        path: format!("assets/{}", dest_filename),
        filename: orig_name.to_string(),
        media_type: classify_media_type(ext).to_string(),
        caption: String::new(),
    })
}

/// Load an image asset inside `assets/`, resize to `max_dim` if needed, and encode as PNG.
/// Returns `(png_bytes, width, height)`.
pub fn load_asset_as_png_bytes(
    project_path: &Path,
    relative_asset_path: &str,
    max_dim: u32,
) -> Result<(Vec<u8>, u32, u32), String> {
    let abs_path = resolve_safe_project_subpath(project_path, relative_asset_path, Some("assets/"))?;
    if !abs_path.exists() {
        return Err(format!("Asset not found: {}", relative_asset_path));
    }

    let img = image::open(&abs_path)
        .map_err(|e| format!("Failed to decode image {}: {}", relative_asset_path, e))?;
    let processed = if img.width() > max_dim || img.height() > max_dim {
        img.thumbnail(max_dim, max_dim)
    } else {
        img
    };
    let (w, h) = (processed.width().max(1), processed.height().max(1));

    let mut png_bytes = Cursor::new(Vec::new());
    processed
        .write_to(&mut png_bytes, ImageFormat::Png)
        .map_err(|e| format!("Failed to encode PNG thumbnail: {}", e))?;
    Ok((png_bytes.into_inner(), w, h))
}

/// Decode a `.tiff` / `.tif` file inside the project's `assets/` folder on the fly into a base64 PNG data URL.
pub fn decode_tiff_to_base64_png(
    project_path: &Path,
    relative_asset_path: &str,
    max_dimension: Option<u32>,
) -> Result<String, String> {
    let (png_bytes, _, _) =
        load_asset_as_png_bytes(project_path, relative_asset_path, max_dimension.unwrap_or(960))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(png_bytes);
    Ok(format!("data:image/png;base64,{}", b64))
}

/// Remove files in `assets/` that are neither listed in any entry's `attachments`
/// nor referenced by path/filename in any entry's Markdown body.
pub fn cleanup_unused_assets(project_path: &Path) -> Result<AssetCleanupResult, String> {
    let assets_dir = project_path.join("assets");
    if !assets_dir.exists() {
        return Ok(AssetCleanupResult {
            removed_count: 0,
            freed_bytes: 0,
            removed_files: Vec::new(),
        });
    }

    let entries = load_all_entries(project_path)?;
    let mut referenced_paths = std::collections::HashSet::new();
    for entry in &entries {
        for att in &entry.attachments {
            referenced_paths.insert(att.path.replace('\\', "/"));
        }
    }

    let mut removed_files = Vec::new();
    let mut freed_bytes = 0u64;

    let rd = fs::read_dir(&assets_dir)
        .map_err(|e| format!("Failed to read assets directory: {}", e))?;
    for item in rd.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let rel = format!("assets/{}", fname);
        if referenced_paths.contains(&rel) {
            continue;
        }
        // Keep asset if any entry's Markdown body references its relative path or filename
        let mentioned_in_body = entries
            .iter()
            .any(|e| e.body.contains(&rel) || e.body.contains(fname));
        if mentioned_in_body {
            continue;
        }

        let size = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        fs::remove_file(&path)
            .map_err(|e| format!("Failed to remove unused asset {}: {}", rel, e))?;
        freed_bytes = freed_bytes.saturating_add(size);
        removed_files.push(rel);
    }

    removed_files.sort();
    Ok(AssetCleanupResult {
        removed_count: removed_files.len(),
        freed_bytes,
        removed_files,
    })
}
