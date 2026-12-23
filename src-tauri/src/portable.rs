use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use crate::models::{AppConfig, RecentProject};

static BOOTSTRAP_WARNING: OnceLock<String> = OnceLock::new();

pub fn bootstrap_warning() -> Option<String> {
    BOOTSTRAP_WARNING.get().cloned()
}

pub fn set_bootstrap_warning(msg: String) {
    let _ = BOOTSTRAP_WARNING.set(msg);
}

/// Resolve the strict portable root directory beside the running binary (or AppImage on Linux).
pub fn portable_root_dir() -> PathBuf {
    #[cfg(target_os = "linux")]
    {
        if let Some(appimage) = std::env::var_os("APPIMAGE") {
            let appimage_path = PathBuf::from(appimage);
            if !appimage_path.as_os_str().is_empty()
                && let Some(parent) = appimage_path.parent()
                && !parent.as_os_str().is_empty()
            {
                return parent.to_path_buf();
            }
        }
    }

    std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
}

pub fn data_dir() -> PathBuf {
    portable_root_dir().join("data")
}

pub fn global_templates_dir() -> PathBuf {
    data_dir().join("templates")
}

pub fn app_config_path() -> PathBuf {
    data_dir().join("app_config.json")
}

pub fn projects_dir() -> PathBuf {
    portable_root_dir().join("projects")
}

/// Normalize any path to use forward slashes (`/`) for cross-platform portability.
pub fn to_forward_slash(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

/// Atomically write UTF-8 text ensuring strict LF (`\n`) line endings.
/// Writes to a sibling temporary file, fsyncs, and renames over the destination
/// so a crash or power loss mid-write cannot corrupt existing data.
pub fn write_text_lf(path: &Path, content: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)
        .map_err(|e| format!("Failed to create directory {}: {}", parent.display(), e))?;

    let normalized = content.replace("\r\n", "\n").replace('\r', "\n");
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let tmp_path = parent.join(format!(
        ".{}.{}.tmp",
        file_name,
        &uuid::Uuid::new_v4().to_string()[..8]
    ));

    let write_res = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp_path)?;
        f.write_all(normalized.as_bytes())?;
        f.sync_all()?;
        Ok(())
    })();

    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Failed to write file {}: {}", path.display(), e));
    }

    if let Err(rename_err) = fs::rename(&tmp_path, path) {
        // On Windows, fs::rename may fail if destination exists; remove and retry cleanly.
        #[cfg(target_os = "windows")]
        {
            if path.exists() {
                let _ = fs::remove_file(path);
                if fs::rename(&tmp_path, path).is_ok() {
                    return Ok(());
                }
            }
        }
        let _ = fs::remove_file(&tmp_path);
        return Err(format!(
            "Failed to finalize atomic write for {}: {}",
            path.display(),
            rename_err
        ));
    }

    Ok(())
}

/// Run the first-run portable bootstrapper BEFORE Tauri initializes.
/// Ensures zero app data is written to `~/.local`, `~/.cache`, `%AppData%`, or the Windows Registry.
pub fn bootstrap_portable_environment() -> Result<PathBuf, String> {
    let root = portable_root_dir();
    let data = root.join("data");
    let templates = data.join("templates");
    let projects = root.join("projects");
    let config_path = data.join("app_config.json");

    // Always point OS profile env vars inside portable root FIRST so even on partial
    // failure Tauri/WebView never falls back to host home/AppData directories.
    #[cfg(target_os = "linux")]
    {
        let cache_dir = data.join("linux_profile").join("cache");
        let share_dir = data.join("linux_profile").join("share");
        let config_dir = data.join("linux_profile").join("config");
        // SAFETY: Called single-threaded in main() prior to Tauri / WebKitGTK initialization.
        unsafe {
            std::env::set_var("XDG_CACHE_HOME", &cache_dir);
            std::env::set_var("XDG_DATA_HOME", &share_dir);
            std::env::set_var("XDG_CONFIG_HOME", &config_dir);
        }
        fs::create_dir_all(&cache_dir)
            .map_err(|e| format!("Failed to create linux cache dir: {}", e))?;
        fs::create_dir_all(&share_dir)
            .map_err(|e| format!("Failed to create linux share dir: {}", e))?;
        fs::create_dir_all(&config_dir)
            .map_err(|e| format!("Failed to create linux config dir: {}", e))?;
    }

    #[cfg(target_os = "windows")]
    {
        let webview2_profile = data.join("webview2_profile");
        // SAFETY: Called single-threaded in main() prior to Tauri / WebView2 initialization.
        unsafe {
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &webview2_profile);
        }
        fs::create_dir_all(&webview2_profile)
            .map_err(|e| format!("Failed to create webview2_profile dir: {}", e))?;
    }

    fs::create_dir_all(&data).map_err(|e| format!("Failed to create data dir: {}", e))?;
    fs::create_dir_all(&templates)
        .map_err(|e| format!("Failed to create data/templates dir: {}", e))?;
    fs::create_dir_all(&projects)
        .map_err(|e| format!("Failed to create projects dir: {}", e))?;

    if !config_path.exists() {
        let default_cfg = AppConfig::default();
        let json = serde_json::to_string_pretty(&default_cfg)
            .map_err(|e| format!("Failed to serialize default app_config.json: {}", e))?;
        write_text_lf(&config_path, &(json + "\n"))?;
    }

    #[cfg(all(target_os = "windows", feature = "bundle-webview2"))]
    {
        bootstrap_bundled_webview2(&root)?;
    }

    Ok(root)
}

#[cfg(all(target_os = "windows", feature = "bundle-webview2"))]
fn bootstrap_bundled_webview2(root: &Path) -> Result<(), String> {
    let runtime_dir = root.join("runtime").join("webview2");
    let marker = runtime_dir.join(".extracted_ok");
    let already_extracted =
        marker.exists() && resolve_webview2_exec_dir(&runtime_dir).join("msedgewebview2.exe").exists();

    if !already_extracted {
        let candidate_zips = [
            root.join("resources").join("webview2-fixed.zip"),
            root.join("src-tauri").join("resources").join("webview2-fixed.zip"),
            root.join("webview2-fixed.zip"),
        ];

        if let Some(zip_path) = candidate_zips.iter().find(|p| p.exists()) {
            let staging_dir = root.join("runtime").join("webview2.tmp");
            if staging_dir.exists() {
                let _ = fs::remove_dir_all(&staging_dir);
            }
            fs::create_dir_all(&staging_dir)
                .map_err(|e| format!("Failed to create runtime/webview2.tmp dir: {}", e))?;

            let file = fs::File::open(zip_path)
                .map_err(|e| format!("Failed to open {}: {}", zip_path.display(), e))?;
            let mut archive = zip::ZipArchive::new(file)
                .map_err(|e| format!("Invalid webview2-fixed.zip archive: {}", e))?;

            for i in 0..archive.len() {
                let mut entry = archive
                    .by_index(i)
                    .map_err(|e| format!("Failed to read zip entry {}: {}", i, e))?;
                let Some(enclosed) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
                    continue;
                };
                let out_path = staging_dir.join(enclosed);
                if entry.is_dir() {
                    fs::create_dir_all(&out_path)
                        .map_err(|e| format!("Failed to create dir {}: {}", out_path.display(), e))?;
                } else {
                    if let Some(parent) = out_path.parent() {
                        fs::create_dir_all(parent)
                            .map_err(|e| format!("Failed to create dir {}: {}", parent.display(), e))?;
                    }
                    let mut outfile = fs::File::create(&out_path)
                        .map_err(|e| format!("Failed to create file {}: {}", out_path.display(), e))?;
                    std::io::copy(&mut entry, &mut outfile)
                        .map_err(|e| format!("Failed to extract {}: {}", out_path.display(), e))?;
                }
            }

            write_text_lf(&staging_dir.join(".extracted_ok"), "ok\n")?;
            if runtime_dir.exists() {
                let _ = fs::remove_dir_all(&runtime_dir);
            }
            fs::rename(&staging_dir, &runtime_dir)
                .map_err(|e| format!("Failed to finalize runtime/webview2: {}", e))?;
        }
    }

    if runtime_dir.exists() {
        let exec_dir = resolve_webview2_exec_dir(&runtime_dir);
        // SAFETY: Called single-threaded in main() prior to Tauri / WebView2 initialization.
        unsafe {
            std::env::set_var("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", &exec_dir);
        }
    }

    Ok(())
}

#[cfg(all(target_os = "windows", feature = "bundle-webview2"))]
fn resolve_webview2_exec_dir(runtime_dir: &Path) -> PathBuf {
    if runtime_dir.join("msedgewebview2.exe").exists() {
        return runtime_dir.to_path_buf();
    }
    if let Ok(entries) = fs::read_dir(runtime_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() && p.join("msedgewebview2.exe").exists() {
                return p;
            }
        }
    }
    runtime_dir.to_path_buf()
}

pub fn load_app_config() -> AppConfig {
    let path = app_config_path();
    if let Ok(content) = fs::read_to_string(&path) {
        match serde_json::from_str::<AppConfig>(&content) {
            Ok(cfg) => return cfg,
            Err(err) => {
                eprintln!("Malformed app_config.json ({}); backing up before reset.", err);
                let backup = path.with_extension("json.bak");
                let _ = fs::copy(&path, &backup);
            }
        }
    }
    AppConfig::default()
}

pub fn save_app_config(cfg: &AppConfig) -> Result<(), String> {
    let json = serde_json::to_string_pretty(cfg)
        .map_err(|e| format!("Failed to serialize app config: {}", e))?;
    write_text_lf(&app_config_path(), &(json + "\n"))
}

pub fn record_recent_project(title: &str, project_path: &Path) -> Result<AppConfig, String> {
    let mut cfg = load_app_config();
    let normalized = to_forward_slash(project_path);
    let now = chrono::Utc::now().to_rfc3339();
    cfg.last_project_path = Some(normalized.clone());
    cfg.recent_projects.retain(|r| r.path != normalized);
    cfg.recent_projects.insert(
        0,
        RecentProject {
            title: title.to_string(),
            path: normalized,
            last_opened: now,
        },
    );
    cfg.recent_projects.truncate(20);
    save_app_config(&cfg)?;
    Ok(cfg)
}
