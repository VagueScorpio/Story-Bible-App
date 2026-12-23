// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Run strict portable bootstrapper BEFORE Tauri initializes so all WebView
    // caches, profiles, configs, and project folders remain beside the executable.
    if let Err(err) = story_bible_lib::portable::bootstrap_portable_environment() {
        eprintln!("Warning: portable bootstrapper encountered an error: {}", err);
        story_bible_lib::portable::set_bootstrap_warning(format!(
            "Portable folder may be read-only or inaccessible: {}",
            err
        ));
    }

    story_bible_lib::run()
}
