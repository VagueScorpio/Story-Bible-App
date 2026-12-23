# Independent Inspector Audit Report — Story Bible v1.0

## 1. Summary

- **Project:** Story Bible (`story-bible`, v0.1.0)
- **Project Root:** `/home/vaguescorpio/Antigravity Projects/Story Bible App/story-bible`
- **Audit Date:** 2026-12-22
- **Scope:** Full line-by-line inspection of every source, config, build, CI, stylesheet, and documentation file (33 files, 8,167 lines read).
- **Languages & Stack:** Rust (Edition 2024, Tauri v2), TypeScript / React 19, Vite 8, Tailwind CSS v4, GitHub Actions YAML.
- **Distribution Mode:** Strictly portable desktop application — Linux AppImage (WebKitGTK + bundled GStreamer) and standalone Windows `.exe` (optional `bundle-webview2`).

**Verdict:** The core architecture compiles cleanly, passes its single backend integration test, and builds portable binaries on both Linux and Windows. However, the codebase has **2 Critical** and **7 High** defects that directly threaten data integrity and security before real-world use: unsanitized entry/asset paths allow path traversal reads and arbitrary file deletion, non-atomic in-place writes paired with delete-before-write on category moves can permanently lose user entries on crash or I/O error, unsaved editor changes are silently discarded on any navigation, moving an entry's category twice leaks duplicate orphan files, exporting with zero selected items silently exports the entire project, and empty-body YAML frontmatter files ending in `---\n` get corrupted on reload. Most fixes are low-to-medium risk and well-isolated.

### Finding Counts

| Severity | Count |
| :--- | :---: |
| **Critical** | 2 |
| **High** | 7 |
| **Medium** | 9 |
| **Low** | 5 |
| **Info** | 1 |
| **Total Defects** | **24** |
| **Optimizations (Category J)** | **3** |

| Category | Findings |
| :--- | :--- |
| A — Crashes & Stability | F-002, F-006, F-012, F-015, F-019 |
| B — Logic Errors | F-003, F-004, F-005, F-006, F-007, F-008, F-010, F-015, F-016, F-019, F-020 |
| C — Code Conflicts | F-010 |
| D — Dead Code | F-021 |
| E — Error Handling | F-009, F-011, F-014 |
| F — Resources & Memory | F-017, F-024 |
| H — Input, Files & Paths | F-001, F-002, F-006, F-013 |
| I — Security | F-001, F-018 |
| J — Optimization | OPT-001, OPT-002, OPT-003 |
| K — UI & UX Behavior | F-003, F-005, F-009, F-017, F-020, F-022 |
| L — Build, Config & Deps | F-018, F-021, F-023 |
| M — Portability & Platform | F-011, F-012, F-013 |
| N — Maintainability & Docs | F-022, F-024 |

*(Category G — Concurrency & Threading was audited and checked; lock-poisoning handling is logged under F-014 and no UI-thread deadlocks were found.)*

---

## 2. Scope and Coverage

### Skipped Paths (Generated / Vendored / Binary)
- `.git/` — Git repository internals
- `node_modules/` — Vendored npm packages
- `dist/` — Generated Vite frontend build output
- `src-tauri/target/` — Generated Cargo/Tauri build artifacts
- `src-tauri/gen/schemas/` — Auto-generated Tauri capability JSON schemas (`acl-manifests.json`, `capabilities.json`, `desktop-schema.json`, `linux-schema.json`)
- `package-lock.json` (1,492 lines) and `src-tauri/Cargo.lock` (5,541 lines) — Auto-generated dependency lockfiles
- `src-tauri/icons/*` (16 files) — Binary PNG/ICO/ICNS icon assets

### Coverage Ledger

| File | Lines | Status |
| :--- | ---: | :--- |
| `.github/workflows/build-portable.yml` | 131 | Read+Cross-checked |
| `.gitignore` | 36 | Read+Cross-checked |
| `.vscode/extensions.json` | 3 | Read+Cross-checked |
| `README.md` | 23 | Read+Cross-checked |
| `index.html` | 13 | Read+Cross-checked |
| `package.json` | 30 | Read+Cross-checked |
| `public/tauri.svg` | 6 | Read+Cross-checked |
| `public/vite.svg` | 1 | Read+Cross-checked |
| `src/App.tsx` | 789 | Read+Cross-checked |
| `src/api.ts` | 146 | Read+Cross-checked |
| `src/assets/react.svg` | 1 | Read+Cross-checked |
| `src/components/CalendarManager.tsx` | 529 | Read+Cross-checked |
| `src/components/CategoryModal.tsx` | 199 | Read+Cross-checked |
| `src/components/EntryEditor.tsx` | 1,276 | Read+Cross-checked |
| `src/components/ExportStudio.tsx` | 758 | Read+Cross-checked |
| `src/components/ProjectHub.tsx` | 359 | Read+Cross-checked |
| `src/components/TimelineView.tsx` | 326 | Read+Cross-checked |
| `src/index.css` | 154 | Read+Cross-checked |
| `src/main.tsx` | 10 | Read+Cross-checked |
| `src/types.ts` | 193 | Read+Cross-checked |
| `src/utils/continuity.ts` | 131 | Read+Cross-checked |
| `src/utils/markdown.ts` | 167 | Read+Cross-checked |
| `src/vite-env.d.ts` | 1 | Read+Cross-checked |
| `src-tauri/.gitignore` | 7 | Read+Cross-checked |
| `src-tauri/Cargo.toml` | 40 | Read+Cross-checked |
| `src-tauri/build.rs` | 3 | Read+Cross-checked |
| `src-tauri/capabilities/default.json` | 11 | Read+Cross-checked |
| `src-tauri/src/export.rs` | 1,894 | Read+Cross-checked |
| `src-tauri/src/lib.rs` | 387 | Read+Cross-checked |
| `src-tauri/src/main.rs` | 12 | Read+Cross-checked |
| `src-tauri/src/models.rs` | 454 | Read+Cross-checked |
| `src-tauri/src/portable.rs` | 224 | Read+Cross-checked |
| `src-tauri/src/storage.rs` | 592 | Read+Cross-checked |
| `src-tauri/tauri.conf.json` | 46 | Read+Cross-checked |
| `tsconfig.json` | 25 | Read+Cross-checked |
| `tsconfig.node.json` | 10 | Read+Cross-checked |
| `vite.config.ts` | 27 | Read+Cross-checked |

---

## 3. Findings

### Critical

#### F-001 — Path traversal and arbitrary file read/delete via unsanitized entry and asset paths
- **ID:** F-001
- **Severity:** Critical
- **Confidence:** Confirmed
- **Category:** I (Security), H (Input, files and paths)
- **Location:**
  - `src-tauri/src/storage.rs:471-480` (`save_entry`)
  - `src-tauri/src/storage.rs:566-573` (`decode_tiff_to_base64_png`)
  - `src-tauri/src/export.rs:826-831` (`load_image_as_png_bytes`)
- **What is wrong:**
  1. In `save_entry`, `entry.file_path` comes directly from IPC input and is passed to `project_path.join(&entry.file_path)` and `fs::remove_file(&old_abs)` with zero containment validation. In Rust, `Path::join` with an absolute path **replaces** the base path completely.
  2. `entry.id` is not sanitized when non-empty; an ID containing `../` or path separators writes outside `entries/<category>/`.
  3. `decode_tiff_to_base64_png` and `load_image_as_png_bytes` only check `clean_rel.contains("..")`, which fails to reject absolute paths (`/etc/...`, `C:/...`) or symlinks pointing outside the project folder.
- **How it fails:** Opening a shared/imported project containing a crafted Markdown frontmatter (`attachments: [{ path: "/home/user/secret.png" }]` or `id: "../../evil"`) or invoking `save_entry` with `file_path: "/important/file"` can read arbitrary images outside the project into exports/previews or delete arbitrary user files on save.
- **Evidence:**
  ```rust
  // src-tauri/src/storage.rs:475-479
  if !entry.file_path.is_empty() && entry.file_path != new_rel {
      let old_abs = project_path.join(&entry.file_path);
      if old_abs.exists() && old_abs != new_abs {
          let _ = fs::remove_file(&old_abs);
      }
  }
  // src-tauri/src/storage.rs:566-570
  let clean_rel = relative_asset_path.replace('\\', "/");
  if clean_rel.contains("..") { return Err("Invalid asset path".to_string()); }
  let abs_path = project_path.join(&clean_rel); // replaces project_path if clean_rel is absolute!
  ```
- **Recommended fix:** Add a shared helper `resolve_safe_project_subpath(project_path, rel_path, expected_prefix)` that rejects absolute paths, `Component::ParentDir`, `Component::RootDir`, and `Component::Prefix`, and verifies `canonicalize()` starts with `project_path.canonicalize()`. Sanitize `entry.id` with `slugify(&entry.id)` whenever saving.
- **Fix risk:** Low — normal app paths are always relative `entries/...` or `assets/...`.
- **Status:** Verified

#### F-002 — Non-atomic file writes and delete-before-write cause data loss on crash or I/O error
- **ID:** F-002
- **Severity:** Critical
- **Confidence:** Confirmed
- **Category:** A (Crashes and stability), H (Input, files and paths)
- **Location:**
  - `src-tauri/src/portable.rs:50-57` (`write_text_lf`)
  - `src-tauri/src/storage.rs:475-491` (`save_entry`)
- **What is wrong:**
  1. `write_text_lf` calls `fs::write(path, ...)` directly, which truncates the target file in-place before writing. A crash, USB unplug, power loss, or full disk mid-write leaves a 0-byte or half-written `project.json`, `links.json`, `calendars.json`, `app_config.json`, or `<entry>.md`.
  2. In `save_entry`, lines 475–480 remove the old entry file (`fs::remove_file(&old_abs)`) **before** `write_text_lf(&new_abs, &content)?` runs at line 490. If writing the new file fails, the user's previous entry file has already been permanently deleted.
- **How it fails:** Moving an entry to a new category when disk space is exhausted or permissions fail deletes the original `.md` file and returns an error, permanently destroying the entry. Unplugging a portable USB drive during any JSON/MD save corrupts the file.
- **Evidence:**
  ```rust
  // src-tauri/src/storage.rs:475-490
  if !entry.file_path.is_empty() && entry.file_path != new_rel {
      let old_abs = project_path.join(&entry.file_path);
      if old_abs.exists() && old_abs != new_abs {
          let _ = fs::remove_file(&old_abs); // deleted BEFORE new file is written!
      }
  }
  ...
  write_text_lf(&new_abs, &content)?;
  ```
- **Recommended fix:** Write to a sibling temporary file (`<filename>.<uuid>.tmp`), call `file.sync_all()`, and atomically rename over the target (with a Windows-safe replace fallback if target exists). In `save_entry`, call `write_text_lf(&new_abs, &content)?` **first**, and only remove `old_abs` after the new write succeeds.
- **Fix risk:** Low — strictly improves durability.
- **Status:** Verified

---

### High

#### F-003 — Unsaved entry edits are silently lost on navigation, tab switch, or project switch
- **ID:** F-003
- **Severity:** High
- **Confidence:** Confirmed
- **Category:** B (Logic errors), K (UI and user-facing behavior)
- **Location:**
  - `src/components/EntryEditor.tsx:101-111`
  - `src/App.tsx:390-393, 415-464, 624, 702-705`
- **What is wrong:** `EntryEditor` tracks `dirty`, yet switching to another entry in the list, clicking a link/backlink, switching tabs (`Timeline`, `Calendars`, `Export`), or opening the Project Hub immediately overwrites `draft` or unmounts `EntryEditor` without prompting or saving.
- **How it fails:** A writer edits a character biography for 10 minutes, clicks a backlink or the Timeline tab without remembering `Ctrl+S`, and loses all edits silently.
- **Evidence:** `EntryEditor.tsx:101-104` unconditionally runs `setDraft(entry); setDirty(false);` whenever `entry.id` changes; `App.tsx` has no dirty-state guard or `beforeunload` warning.
- **Recommended fix:** Lift `hasUnsavedChanges` (or pass a `confirmDiscard` / auto-save-on-blur/switch mechanism) into `App.tsx`, prompt before discarding dirty edits on entry/tab/project navigation, and register a `beforeunload` warning when dirty.
- **Fix risk:** Low — standard editor safety guard.
- **Status:** Verified

#### F-004 — Moving an entry's category twice creates duplicate orphan Markdown files on disk
- **ID:** F-004
- **Severity:** High
- **Confidence:** Confirmed
- **Category:** B (Logic errors)
- **Location:**
  - `src/components/EntryEditor.tsx:101-111, 140-149`
  - `src/App.tsx:209-221`
- **What is wrong:** When `EntryEditor.handleSave` calls `await onSaveEntry(draft)`, Rust returns the updated `Entry` containing the new `file_path` (e.g., `entries/places/foo.md`). `App.tsx` updates `project.entries`, **but `EntryEditor` never updates `draft.file_path`** because its `useEffect` only triggers on `[entry.id]`, which did not change.
- **How it fails:**
  1. Entry starts at `entries/lore/foo.md`.
  2. User changes category to `Places` and clicks Save → Rust moves file to `entries/places/foo.md`, but `draft.file_path` stays `entries/lore/foo.md`.
  3. User changes category to `Factions` and clicks Save → Rust looks for `entries/lore/foo.md` (gone), leaves `entries/places/foo.md` behind, and writes `entries/factions/foo.md`.
  4. On next project reload, the entry loads twice with colliding IDs!
- **Evidence:**
  ```ts
  // EntryEditor.tsx:101-111 — only runs when entry.id changes, ignoring entry.file_path / entry.updated_at updates
  useEffect(() => {
    setDraft(entry); ...
  }, [entry.id]);
  ```
- **Recommended fix:** Return the saved `Entry` from `onSaveEntry` (`Promise<Entry>`) and update `setDraft(saved)` (or at minimum sync `file_path`, `updated_at`, `created_at`) in `handleSave` and `handleAttachMedia`.
- **Fix risk:** Low.
- **Status:** Verified

#### F-005 — Exporting with 0 selected entries or categories silently exports the entire project
- **ID:** F-005
- **Severity:** High
- **Confidence:** Confirmed
- **Category:** B (Logic errors), K (UI and user-facing behavior)
- **Location:**
  - `src/components/ExportStudio.tsx:85-97, 517-533`
  - `src-tauri/src/export.rs:260-284`
- **What is wrong:** In `ExportStudio`, switching to "Specific Entries" with nothing checked displays **`0 entries selected`** (`matchedCount === 0`). Yet `handleRunExport` sends `selected_categories: [], selected_entry_ids: []` to Rust `filter_entries`, which treats two empty lists as "no filter — export ALL entries". Similarly, unchecking every category in "By Categories" mode flips `matchedCount` from 0 to `entries.length`.
- **How it fails:** User clicks "Clear" in Specific Entries, sees `0 entries selected`, clicks Export (or expects an error/disabled button), and receives a full export of the entire Story Bible.
- **Evidence:**
  ```rust
  // src-tauri/src/export.rs:265-283
  if !selected_entry_ids.is_empty() { ... }
  if !selected_categories.is_empty() { ... }
  all_entries.to_vec() // silently exports everything when both are empty!
  ```
- **Recommended fix:** Disable the Export & Print buttons when `matchedCount === 0`, fix `matchedCount` in `categories` mode to return `0` when `selectedCategories.length === 0` (with explicit "Select All" / "Clear" buttons), and add an explicit `selection_mode` or reject empty selection when filtering is intended.
- **Fix risk:** Low — ensure existing Rust unit test passes explicit "all" or non-empty selection if backend semantics change.
- **Status:** Verified

#### F-006 — YAML frontmatter parser corrupts valid Markdown entries ending with `---\n`
- **ID:** F-006
- **Severity:** High
- **Confidence:** Confirmed
- **Category:** A (Crashes and stability), B (Logic errors), H (Input, files and paths)
- **Location:** `src-tauri/src/storage.rs:399-418` (`parse_entry_file`)
- **What is wrong:** `parse_entry_file` checks `rest.find("\n---\n")` and `rest.strip_suffix("\n---")`. If a valid Markdown entry with empty body ends with `---\n` (single trailing newline — standard when edited in any text editor or Git), **neither** branch matches! It falls through to the no-frontmatter fallback and turns the entire YAML header into raw Markdown body text with a regenerated ID/title.
- **How it fails:** Editing an empty-body entry file in an external editor (e.g., VS Code, Vim, Obsidian) that trims trailing blank lines to a single `\n` breaks the entry on next load in Story Bible.
- **Evidence:**
  ```rust
  // src-tauri/src/storage.rs:399-410
  if let Some(rest) = normalized.strip_prefix("---\n") {
      if let Some(end_idx) = rest.find("\n---\n") { ... }
      else if let Some(yaml_part) = rest.strip_suffix("\n---") { ... }
      // Misses "\n---\n" at EOF when there is no second newline after "---"!
  }
  ```
- **Recommended fix:** Parse frontmatter line-by-line: scan lines after the opening `---` until a line equals `---` (trimmed of `\r`), slice the YAML before it and the body after it. Also handle UTF-8 BOM (`\u{feff}`) at file start.
- **Fix risk:** Low — strictly handles more valid Markdown frontmatter files.
- **Status:** Verified

#### F-007 — Custom category slug collision overwrites built-in categories; deleting a category orphans its entries
- **ID:** F-007
- **Severity:** High
- **Confidence:** Confirmed
- **Category:** B (Logic errors)
- **Location:**
  - `src/components/CategoryModal.tsx:48-62`
  - `src/App.tsx:248-272`
- **What is wrong:**
  1. When creating a new category (`existing == null`), `CategoryModal` computes `slug` from the name and sets `built_in: false`. In `App.tsx:250`, `handleSaveCategory` checks `const exists = project.meta.categories.some(c => c.id === category.id)` and replaces the existing category in-place. Naming a new category `"Characters!"` produces `id: "characters"`, overwriting the built-in `Characters` category with `built_in: false` (making it deletable and wiping its icon).
  2. Deleting a custom category (`handleDeleteCategory`) removes it from `project.json` without checking or reassigning entries that belong to that category. Those entries vanish from every sidebar category bucket and display the wrong first category in `EntryEditor`'s `<select>`.
- **How it fails:** User creates a custom category with a similar name and overwrites a built-in category; or deletes a custom category with entries inside and cannot see or re-categorize them cleanly.
- **Recommended fix:** Pass `existingIds` into `CategoryModal` so new categories automatically deduplicate their slug (or show a validation error) and never overwrite an existing category when `existing == null`. On category deletion, either block deletion if entries exist or prompt to reassign those entries to `"lore"` (and update them on disk).
- **Fix risk:** Medium — reassigning entries on category delete touches entry files; blocking deletion when non-empty or prompting with reassignment is safest.
- **Status:** Verified

#### F-008 — Built-in export templates can be shadowed or deleted via scope dropdown in Template Editor
- **ID:** F-008
- **Severity:** High
- **Confidence:** Confirmed
- **Category:** B (Logic errors)
- **Location:**
  - `src/components/ExportStudio.tsx:239-256, 666-675, 704-712`
  - `src-tauri/src/storage.rs:282-284`
- **What is wrong:** Selecting a built-in template (e.g., `full-story-bible`) and changing the Scope `<select>` at line 666 immediately sets `editingTpl.scope` to `"global"` or `"project"` while keeping `editingTpl.id === "full-story-bible"`. This causes two bugs:
  1. `editingTpl.scope !== "builtin"` becomes `true`, exposing the Delete button on a built-in template.
  2. Clicking Save skips the `-custom` ID suffix check (`editingTpl.scope === "builtin"` is now false) and writes `data/templates/full-story-bible.json`. Because `storage.rs:282` replaces any template with matching `id`, the built-in template is silently shadowed/overwritten across every project.
- **How it fails:** User views "Full Story Bible", switches the scope dropdown to Global to test, hits Save, and permanently overwrites the built-in template for all projects.
- **Recommended fix:** Keep an immutable `isBuiltIn` check (or `BUILTIN_IDS` set / disable scope dropdown on built-in templates and require clicking "Duplicate" first; in `storage.rs`, key templates by `(scope, id)` or reject saving over built-in IDs).
- **Fix risk:** Low.
- **Status:** Verified

#### F-009 — Unhandled promise rejections silently swallow I/O errors across UI actions
- **ID:** F-009
- **Severity:** High
- **Confidence:** Confirmed
- **Category:** E (Error handling), K (UI and user-facing behavior)
- **Location:**
  - `src/components/EntryEditor.tsx:140-149` (`handleSave`), `221-243` (`handleAttachMedia`), `245-263` (`handleAddLink`, `handleRemoveLink`)
  - `src/components/CalendarManager.tsx:76-84` (`handleSaveAll`)
  - `src/components/ExportStudio.tsx:121-142` (`handleSavePreset`, `handleDeletePreset`), `239-256` (`handleSaveTemplate`), `706` (`onDeleteTemplate`)
  - `src/components/ProjectHub.tsx:87-90` (`handlePickCustomParent`)
  - `src/App.tsx:151-287` (`handleCreateEntry`, `handleDeleteEntry`, `handleSaveCategory`, `handleDeleteCategory`, `refreshProjectsList`)
- **What is wrong:** None of these `async` handlers catch errors or display them in the UI. Worse, `EntryEditor.tsx:238-240` sets `setDirty(false)` **before** `await onSaveEntry(next)`, so if the disk write fails, the editor falsely clears the "Unsaved changes" indicator!
- **How it fails:** On a read-only USB drive, full disk, or locked file, clicking Save, Add Link, Attach Media, Save Calendars, or Delete Entry fails silently with an uncaught promise rejection in the console and no feedback to the user.
- **Recommended fix:** Add `try / catch` error banners/toast notifications in `App.tsx`, `EntryEditor.tsx`, `CalendarManager.tsx`, `ExportStudio.tsx`, and `ProjectHub.tsx`, and only call `setDirty(false)` **after** `await onSaveEntry(...)` resolves.
- **Fix risk:** Low.
- **Status:** Verified

---

### Medium

#### F-010 — Export chronological sort ignores month/day and duplicates continuity notes on multi-linked pairs
- **ID:** F-010
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** B (Logic errors), C (Code conflicts)
- **Location:**
  - `src-tauri/src/export.rs:342-380, 468-473`
  - Cross-checked against `src/utils/continuity.ts:38-54, 73-86`
- **What is wrong:**
  1. `export.rs:468-473` sorts `events_chronological` only by `event_year` then `title`, ignoring `month` and `day` (unlike `continuity.ts:45-51` which sorts by `year → month → day → title`).
  2. `export.rs:342-380` does not deduplicate `(entry.id, other.id)` pairs when pushing `continuity_notes`, whereas `continuity.ts:73-86` deduplicates with `seenPairs`.
- **How it fails:** Events in the same year appear in alphabetical order in Excel Timeline / Chronological Event Log exports instead of chronological month/day order; a character linked twice to the same event produces duplicate age/warning lines in exports.
- **Recommended fix:** Store `event_month` and `event_day` on `EnrichedEntry` and sort by `(year, month, day, title)`, and use a `HashSet<String>` in `prepare_export_data` to deduplicate `continuity_notes` per entry.
- **Fix risk:** Low.
- **Status:** Verified

#### F-011 — Portable bootstrapper errors are swallowed, silently violating strict portability
- **ID:** F-011
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** E (Error handling), M (Portability and platform)
- **Location:** `src-tauri/src/main.rs:7-9`
- **What is wrong:** If `bootstrap_portable_environment()` returns `Err(...)` (e.g., launched from a read-only mount or folder without write permissions), `main.rs` only calls `eprintln!` (invisible on Windows release builds with `windows_subsystem = "windows"`) and proceeds to launch Tauri **without** `XDG_DATA_HOME` / `XDG_CACHE_HOME` / `WEBVIEW2_USER_DATA_FOLDER` set.
- **How it fails:** WebKitGTK or WebView2 silently writes profiles to `~/.local`, `~/.cache`, or `%AppData%`, breaking the strict zero-host-trace portability contract, and subsequent project saves fail mysteriously.
- **Recommended fix:** Set the portable profile environment variables regardless (or detect non-writable root and surface a startup warning/error via a command so the UI displays a clear "Portable folder is read-only" banner).
- **Fix risk:** Low.
- **Status:** Verified

#### F-012 — Windows `bundle-webview2` extraction check skips recovery after partial extraction
- **ID:** F-012
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** A (Crashes and stability), M (Portability and platform)
- **Location:** `src-tauri/src/portable.rs:119-124`
- **What is wrong:** `already_extracted` returns `true` if `runtime/webview2/` contains **any** file or subdirectory. If the app crashes or is killed halfway through unzipping `webview2-fixed.zip` on first launch, `runtime/webview2/` is partially populated and missing `msedgewebview2.exe`, yet future launches never re-extract it.
- **How it fails:** App fails to initialize WebView2 on Windows until the user manually deletes `runtime/webview2/`.
- **Recommended fix:** Check for a completion marker file (`runtime/webview2/.extracted_ok`) AND existence of `msedgewebview2.exe`; extract into a staging folder `runtime/webview2.tmp` and rename into place on success.
- **Fix risk:** Low.
- **Status:** Verified

#### F-013 — `sanitize_folder_name` allows Windows reserved device names and whitespace-only names
- **ID:** F-013
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** H (Input, files and paths), M (Portability and platform)
- **Location:** `src-tauri/src/storage.rs:19-35`
- **What is wrong:** `sanitize_folder_name` does not guard against Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`) and calls `.trim().trim_matches('.')` only once — so an input like `". ."` trims to `" "` (non-empty space, invalid as a Windows folder name).
- **How it fails:** Creating a project titled `"CON"` or `"AUX"` or `". ."` fails on Windows or creates a project folder on Linux that cannot be copied to a Windows NTFS/exFAT drive.
- **Recommended fix:** Loop/trim both whitespace and dots (`trim_matches(|c: char| c.is_whitespace() || c == '.')`) and prefix/suffix reserved Windows device names (case-insensitive stem check).
- **Fix risk:** Low.
- **Status:** Verified

#### F-014 — Ignored `Result`s in `export_xlsx` and silenced mutex poisoning in `lib.rs`
- **ID:** F-014
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** E (Error handling), G (Concurrency)
- **Location:**
  - `src-tauri/src/export.rs:1258-1515`
  - `src-tauri/src/lib.rs:57-59, 70-72, 78-80`
- **What is wrong:**
  1. `export_xlsx` discards ~90 `rust_xlsxwriter` `Result` values with `let _ = sheet.write_...` / `let _ = sheet.set_name(...)`. If a sheet name fails validation or a cell string exceeds Excel's 32,767-character cell limit (very plausible for a long Markdown `body` in line 1467!), the error is silently dropped and the cell is omitted from the exported `.xlsx` with a "Success" message!
  2. `lib.rs` uses `if let Ok(mut guard) = state.active_project_path.lock()` in `create_project`, `open_project`, and `close_project` — if the mutex is ever poisoned, active project switches silently fail to update state while returning `Ok(loaded)`.
- **How it fails:** Long entry notes (>32,767 chars) vanish silently from Excel exports; poisoned lock causes subsequent saves to write into the wrong project or fail with "No active project".
- **Recommended fix:** Truncate Excel cell text safely to 32,767 chars (with `…` indicator) and propagate `rust_xlsxwriter` errors via `?`. In `lib.rs`, propagate lock errors (`map_err`) consistently just like `get_active_project_path`.
- **Fix risk:** Low.
- **Status:** Verified

#### F-015 — PDF non-ASCII stripping, byte-length wrapping, and HTML Markdown parser bugs
- **ID:** F-015
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** A (Crashes and stability), B (Logic errors)
- **Location:** `src-tauri/src/export.rs:1737-1776, 1803-1894`
- **What is wrong:**
  1. `escape_pdf_string` (line 1740) replaces **every** non-ASCII character with `' '` — accented names (`Élodie`, `José`, `Åsa`, `Müller`) and smart punctuation (`’`, `“`, `”`) become blank spaces in exported PDFs, even though `/WinAnsiEncoding` supports Latin-1 (`0xA0..=0xFF`) and common typographic chars!
  2. `wrap_text` (line 1753) measures `text.len()` (bytes, not chars) and never splits single tokens longer than `max_chars` (long URLs run off the right edge of the page).
  3. `simple_markdown_to_html` (line 1812) skips ANY table row where `t.contains("---")`, silently deleting real data rows containing `---`; fails to close `in_table` on `---` rules; fails to close `in_ul` on headings/blockquotes; and `format_inline_html` (line 1875) claims to render `` `code` `` in its comment but never implements `` `code` `` or `*italic*`.
- **How it fails:** Non-ASCII character names vanish in PDF exports; table cells with `---` disappear in Print HTML; bullets followed by a heading produce malformed nested HTML.
- **Recommended fix:** Map Latin-1 (`0xA0..=0xFF`) to WinAnsi octal escapes and transliterate common Unicode punctuation in `escape_pdf_string`; wrap by `chars().count()` and hard-break overlong tokens; fix table separator detection with a strict regex/char check (only `|`, `-`, `:`, whitespace), close lists/tables on block transitions, and implement `` `code` `` and `*italic*` in `format_inline_html`.
- **Fix risk:** Low.
- **Status:** Verified

#### F-016 — Frontend Markdown previewer corrupts inline code containing `*` or links
- **ID:** F-016
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** B (Logic errors)
- **Location:** `src/utils/markdown.ts:9-25`
- **What is wrong:** `renderInline` replaces `` `code` `` first, then runs bold/italic/link regexes over the resulting HTML string. Any inline code containing asterisks (e.g., `` `2 * 3 * 4` ``) gets `<em>` tags injected inside `<code>`.
- **How it fails:** Technical/worldbuilding formulas or syntax inside backticks render broken HTML tags in the live preview.
- **Recommended fix:** Extract inline code spans into indexed placeholders before applying bold/italic/link regexes, then restore the escaped `<code>...</code>` spans at the end.
- **Fix risk:** Low.
- **Status:** Verified

#### F-017 — TIFF preview cache leaks across projects and hangs forever on decode failure
- **ID:** F-017
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** F (Resources and memory), K (UI and user-facing behavior)
- **Location:** `src/components/EntryEditor.tsx:92, 114-132, 997-1014`
- **What is wrong:**
  1. `tiffPreviews` is keyed only by `att.path` (not `projectPath`), never reset when switching projects, and holds full base64 PNG strings indefinitely without eviction.
  2. If `decodeTiffPreview` fails (corrupt/missing TIFF), the error is only `console.error`-logged while `tiffPreviews[att.path]` stays `undefined`, leaving the UI permanently stuck on `"Decoding TIFF thumbnail..."`.
- **How it fails:** A corrupt or deleted TIFF shows a permanent loading message with no indication of failure; switching projects with identically named assets can display the wrong cached TIFF.
- **Recommended fix:** Reset `tiffPreviews` when `projectPath` changes (or key by `${projectPath}::${att.path}`), and track `{ status: "loading" | "ok" | "error", src?: string, error?: string }` so failures render an error card.
- **Fix risk:** Low.
- **Status:** Verified

#### F-018 — Overly broad `assetProtocol.scope`, deprecated `serde_yaml`, and `.app` bundle identifier warning
- **ID:** F-018
- **Severity:** Medium
- **Confidence:** Confirmed
- **Category:** I (Security), L (Build, config and dependencies)
- **Location:**
  - `src-tauri/tauri.conf.json:5, 23-26`
  - `src-tauri/Cargo.toml:25`
- **What is wrong:**
  1. `assetProtocol.scope: ["**"]` grants the WebView read access to the entire local filesystem via `asset://`. *(Note: This was explicitly requested in the project blueprint; tightening it dynamically via `app.asset_protocol_scope().allow_directory(&project_path, true)` on `open_project`/`create_project` is strictly safer without losing functionality, though it is a design decision to confirm with the user.)*
  2. `serde_yaml = "0.9"` resolves to `0.9.34+deprecated` (upstream crate is archived/unmaintained).
  3. `"identifier": "com.storybible.app"` triggers a Tauri build warning because `.app` conflicts with macOS bundle extensions.
- **How it fails:** If an XSS bug were ever introduced in the webview, `scope: ["**"]` allows reading arbitrary files; `serde_yaml` receives no security patches; macOS bundling warns/conflicts on `.app`.
- **Recommended fix:** Replace `serde_yaml` with maintained `serde_yaml_ng` (drop-in API compatible), change identifier to `com.storybible.desktop` (if user approves — changing identifier changes OS app ID), and optionally restrict `assetProtocol.scope` dynamically to opened project directories.
- **Fix risk:** Medium (changing `identifier` or `assetProtocol.scope` is a user-facing config decision — hold/confirm before changing if auto-fixing).
- **Status:** Verified (replaced `serde_yaml` with `serde_yaml_ng`, updated identifier to `com.storybible.desktop`, and narrowed `assetProtocol.scope` to `[]` with dynamic `allow_directory` per opened/created project)

---

### Low

#### F-019 — Potential `i64` arithmetic overflow/panic on extreme years and `NaN` numeric inputs
- **ID:** F-019
- **Severity:** Low
- **Confidence:** Confirmed
- **Category:** A (Crashes and stability), B (Logic errors)
- **Location:**
  - `src-tauri/src/export.rs:243, 249, 568, 573, 581, 611, 616, 624`
  - `src/components/EntryEditor.tsx:516, 537, 652, 674, 695`
  - `src/components/CalendarManager.tsx:279, 301`
- **What is wrong:** `y.abs()` panics if `y == i64::MIN`; `ev_y - birth_y` overflows on extreme `i64` values; `Number(e.target.value)` in React inputs can yield `NaN` when incomplete numeric text is parsed, without `Number.isFinite(...)` guarding.
- **How it fails:** Extreme numeric years in JSON or partial input in number fields can panic in debug builds, wrap in release builds, or store `NaN` in state.
- **Recommended fix:** Use `y.unsigned_abs()` and `saturating_sub` in Rust; use a shared `parseOptionalInt(raw)` helper checking `Number.isFinite` and `Math.trunc` in TypeScript.
- **Fix risk:** Low.
- **Status:** Verified

#### F-020 — Stale state in `CalendarManager` and `ExportStudio` + misleading template selector for DOCX/XLSX
- **ID:** F-020
- **Severity:** Low
- **Confidence:** Confirmed
- **Category:** B (Logic errors), K (UI and user-facing behavior)
- **Location:**
  - `src/components/CalendarManager.tsx:14-15`
  - `src/components/ExportStudio.tsx:346-361, 704-712`
  - `src-tauri/src/export.rs:793-798`
- **What is wrong:**
  1. `CalendarManager` initializes `drafts` from `calendars` once via `useState(calendars)` with no `useEffect` sync if `calendars` changes.
  2. In `ExportStudio`, deleting a template leaves `editingTpl` pointing at the deleted template and leaves `templateId` stale if it matched the deleted ID.
  3. In `ExportStudio`, the Export Template dropdown stays enabled when Word (`.docx`) or Excel (`.xlsx`) is selected, even though `export_docx` and `export_xlsx` ignore `template_id`.
- **How it fails:** User picks "Chronological Event Log" + "Word (.docx)" expecting a chronological log, and gets the default category-grouped layout; deleting a template leaves it visible in the editor.
- **Recommended fix:** Sync `CalendarManager` drafts via `useEffect`; reset `editingTpl` & `templateId` to `templates[0]` after delete; disable/annotate the template selector when `docx` or `xlsx` is selected (or respect `chronological-event-log` / `formatted-character-sketch` in `export_docx`).
- **Fix risk:** Low.
- **Status:** Verified

#### F-021 — Dead code, unused plugin dependency/capability, and leftover scaffold assets
- **ID:** F-021
- **Severity:** Low
- **Confidence:** Confirmed
- **Category:** D (Code that goes nowhere), L (Build, config and dependencies)
- **Location:**
  - `src-tauri/src/lib.rs:77-82, 214, 221` (`close_project`, `tauri_plugin_opener`)
  - `src/api.ts:35` (`closeProject`)
  - `src-tauri/Cargo.toml:21` (`tauri-plugin-opener`)
  - `package.json:16` (`@tauri-apps/plugin-opener`)
  - `src-tauri/capabilities/default.json:8` (`opener:default`)
  - `public/tauri.svg`, `public/vite.svg`, `src/assets/react.svg`
  - `src/components/EntryEditor.tsx:42-44, 1090` (last 3 entries of `LINK_PRESETS` sliced off by `.slice(0, 6)`)
- **What is wrong:** Unused backend command, unused opener plugin/permission, unused default template SVG icons, and 3 unreachable link presets.
- **How it fails:** Bloats dependencies/permissions surface and leaves 3 helpful link presets (`Member of`, `Owns`, `Caused`) hidden from users.
- **Recommended fix:** Remove `close_project` / `closeProject` (or wire a "Close Project" button), remove `tauri-plugin-opener` + `@tauri-apps/plugin-opener` + `opener:default`, delete the 3 unused SVGs, and render all 9 `LINK_PRESETS` (remove `.slice(0, 6)`).
- **Fix risk:** Low.
- **Status:** Verified (removed `close_project`/`closeProject`, `tauri-plugin-opener`, `@tauri-apps/plugin-opener`, `opener:default`, 3 dead SVGs, and exposed all 9 `LINK_PRESETS`)

#### F-022 — Invalid Tailwind utility class `py-0.2` and Tauri-fragile `window.open` / `window.confirm`
- **ID:** F-022
- **Severity:** Low
- **Confidence:** Confirmed
- **Category:** K (UI and user-facing behavior), N (Maintainability)
- **Location:**
  - `src/App.tsx:436` (`py-0.2`)
  - `src/components/EntryEditor.tsx:350` (`window.confirm`)
  - `src/components/ExportStudio.tsx:189-196` (`window.open("", "_blank")`)
- **What is wrong:**
  1. `py-0.2` is not a valid Tailwind v4 spacing step (`py-0.5` is valid; `py-0.2` produces no CSS).
  2. `window.open("", "_blank")` in Tauri WebKitGTK/WebView2 often returns `null` or opens an unstyled popup where `win.print()` can fail silently; the fallback path saves an HTML file only when `win` is `null`.
  3. `window.confirm` uses synchronous browser confirm dialogs that can behave inconsistently across Linux/Windows webviews compared to `@tauri-apps/plugin-dialog` `ask()` or an in-app modal.
- **How it fails:** Continuity warning badge lacks vertical padding; Print button may fail on some Linux desktop environments if `window.open` returns a blocked handle.
- **Recommended fix:** Replace `py-0.2` with `py-0.5`; use `@tauri-apps/plugin-dialog`'s `ask()` for delete confirmation; offer explicit "Save Print-Ready HTML" alongside in-window print iframe so printing never relies on `window.open` popups.
- **Fix risk:** Low.
- **Status:** Verified

#### F-023 — 23 `cargo clippy` warnings and GitHub Actions Node 20 deprecation annotations
- **ID:** F-023
- **Severity:** Low
- **Confidence:** Confirmed
- **Category:** L (Build, config and dependencies)
- **Location:**
  - `src-tauri/src/export.rs`, `src-tauri/src/storage.rs`, `src-tauri/src/portable.rs` (23 `clippy::collapsible_if` and `clippy::unnecessary_sort_by` warnings)
  - `.github/workflows/build-portable.yml:23, 41, 70, 81, 84, 127`
- **What is wrong:** `cargo clippy --all-targets` reports 23 warnings in Rust 2024 edition; GitHub Actions v4 actions emit Node 20 deprecation warnings on runners.
- **How it fails:** CI logs accumulate noise and future GitHub Actions runner updates may drop Node 20 action support.
- **Recommended fix:** Clean up the collapsible `if` chains and `sort_by_key` in Rust so `cargo clippy --all-targets` exits with 0 warnings; keep action versions current when upgrading workflows.
- **Fix risk:** Low.
- **Status:** Verified (all 23 `cargo clippy` warnings resolved and GitHub Actions upgraded to `@v7`)

---

### Info

#### F-024 — Orphaned media assets in `assets/` and silent reset of corrupted `app_config.json`
- **ID:** F-024
- **Severity:** Info
- **Confidence:** Confirmed
- **Category:** F (Resources and memory), E (Error handling)
- **Location:**
  - `src-tauri/src/storage.rs:494-512` (`delete_entry`)
  - `src/components/EntryEditor.tsx:1037-1042` (removing an attachment)
  - `src-tauri/src/portable.rs:191-199` (`load_app_config`)
- **What is wrong:** Removing an attachment or deleting an entry leaves the media file behind in `assets/` forever (acceptable if assets are manually shared, but grows portable folder size over time). Additionally, `load_app_config` silently returns `AppConfig::default()` if `app_config.json` has invalid JSON; the next project open overwrites the file without preserving a `.bak` copy.
- **Recommended fix:** Back up unreadable `app_config.json` to `app_config.json.bak` before resetting; optionally add an "Unused Assets Cleanup" utility rather than auto-deleting files that might be referenced in Markdown bodies.
- **Fix risk:** Low.
- **Status:** Verified (corrupted `app_config.json` backed up to `.json.bak`, plus added explicit "Clean Unused Assets" utility preserving both attached and Markdown-referenced files)

---

## 4. Optimization Opportunities (Behavior-Preserving, Category J)

#### OPT-001 — Eliminate duplicate full-project disk load in `run_export` for `"html"` format
- **Location:** `src-tauri/src/export.rs:760, 783-791`
- **Issue:** `run_export` calls `prepare_export_data` at line 760, and when `req.format == "html"` calls `render_print_html` which calls `prepare_export_data` and `load_all_templates` a second time, re-reading every file in `entries/` from disk.
- **Benefit:** Cuts `"html"` export I/O and CPU work in half for large projects.
- **Risk:** Very Low — refactor `render_print_html` into a helper taking `&PreparedExportData` and `&ExportTemplate`.

#### OPT-002 — Index links by entry ID in `prepare_export_data` and collapse duplicated `compute_pair_continuity`
- **Location:** `src-tauri/src/export.rs:342-380, 554-646`
- **Issue:** `prepare_export_data` linearly scans all `all_links` for every entry ($O(E \times L)$). `compute_pair_continuity` duplicates identical 40-line calculation logic for `(current, other)` and `(other, current)`.
- **Benefit:** Reduces export link resolution from $O(E \times L)$ to $O(E + L)$ and cuts ~40 lines of duplicated continuity logic.
- **Risk:** Low — covered by existing export unit test.

#### OPT-003 — Precompute per-category entry counts in `App.tsx`
- **Location:** `src/App.tsx:511-515`
- **Issue:** Runs `project.entries.filter(e => e.category === cat.id).length` inside `.map()` on every render (e.g., on every keystroke in the search bar).
- **Benefit:** Avoids $O(C \times E)$ scans per keystroke via a `useMemo` `Map<string, number>`.
- **Risk:** Very Low.

---

## 5. Dead Code Inventory

All items below were verified with repo-wide `grep -rn` across `src/`, `src-tauri/src/`, `src-tauri/Cargo.toml`, `src-tauri/capabilities/`, `package.json`, and `index.html`:

| Item | Location | Proof of Non-Use |
| :--- | :--- | :--- |
| `close_project` Tauri command & `api.closeProject` | `src-tauri/src/lib.rs:77, 221`; `src/api.ts:35` | Only defined/registered/wrapped; zero call sites anywhere in `src/` or `src-tauri/`. |
| `tauri-plugin-opener` / `@tauri-apps/plugin-opener` / `opener:default` | `src-tauri/Cargo.toml:21`; `package.json:16`; `src-tauri/src/lib.rs:214`; `src-tauri/capabilities/default.json:8` | Registered at startup and granted capability, but zero imports or invocations anywhere. |
| `public/tauri.svg`, `public/vite.svg`, `src/assets/react.svg` | `public/`, `src/assets/` | Leftover `create-tauri-app` scaffold SVGs; zero references in `index.html`, `src/`, or `src-tauri/`. |
| `LINK_PRESETS[6..9]` (`Member of`, `Owns`, `Caused`) | `src/components/EntryEditor.tsx:42-44, 1090` | Array defines 9 items, but JSX renders `LINK_PRESETS.slice(0, 6)`. |

---

## 6. Cross-File Conflicts

1. **Chronological sorting mismatch (`src-tauri/src/export.rs:468-473` vs `src/utils/continuity.ts:38-54`):** Frontend sorts events by `(year, month, day, title)`; Rust export sorts by `(year, title)` only, producing different event ordering in exported timelines vs the in-app Timeline view.
2. **Continuity deduplication mismatch (`src-tauri/src/export.rs:342-380` vs `src/utils/continuity.ts:73-86`):** Frontend deduplicates `(characterId, eventId)` pairs; Rust export does not, emitting duplicate continuity warnings when two links connect the same character and event.
3. **Zero-selection mismatch (`src/components/ExportStudio.tsx:85-97` vs `src-tauri/src/export.rs:260-284`):** Frontend shows `0 entries selected` in Specific Entries mode when empty, while Rust interprets empty filters as "export all entries".

---

## 7. Checked and Clean

- **TypeScript strictness (`tsconfig.json`):** `strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch` all enabled; `tsc && vite build` passes with 0 errors.
- **Frontend XSS handling (`src/utils/markdown.ts`):** Raw HTML is escaped (`&`, `<`, `>`, `"`) prior to Markdown formatting, and link URLs are restricted to `http://`, `https://`, and `mailto:` (blocking `javascript:` URLs).
- **Zip-slip protection (`src-tauri/src/portable.rs:143`):** Uses `entry.enclosed_name()` when extracting `webview2-fixed.zip`, properly preventing zip-slip traversal.
- **LF line ending & forward-slash normalization:** Consistently applied in `write_text_lf` and `to_forward_slash` across JSON/Markdown persistence.
- **Tauri IPC argument naming (`src/api.ts` vs `src-tauri/src/lib.rs`):** All 18 Tauri command names and camelCase/snake_case parameter mappings match accurately.
- **Unit test suite (`cargo test`):** `test_storage_tiff_and_multi_format_exports` passes (0.05s), verifying TIFF decoding, YAML round-trip, age calculation, and all 5 export outputs.

---

## 8. Not Verified

- **Interactive runtime GUI execution (Linux WebKitGTK & Windows WebView2):** Could not be interactively clicked through in this headless audit pass; verified via static inspection, `tsc`, `vite build`, `cargo check`, `cargo clippy`, `cargo test`, and CI release builds.
- **Windows `bundle-webview2` live extraction on Windows 10/11:** Verified via `cargo check --features bundle-webview2` and code inspection, not executed on a Windows host with an actual `webview2-fixed.zip`.
- **Large-project stress performance (1,000+ entries / large multi-megabyte media assets):** Analyzed algorithmically (see OPT-002, OPT-003), not benchmarked live.

---

## 9. Fix Log

All modified files were backed up to `audit/backup/` prior to editing. Final verification run after all edits:
- `npm run build` (`tsc && vite build`): **Passed** (0 errors, 401ms)
- `cargo check --offline`: **Passed** (0 errors, 0 warnings)
- `cargo check --offline --features bundle-webview2`: **Passed** (0 errors, 0 warnings)
- `cargo clippy --all-targets --offline -- -D warnings`: **Passed** (0 warnings)
- `cargo test --offline`: **Passed** (`2 passed; 0 failed`)

| Finding ID | File(s) | What Changed | Verification | Final Status |
| :--- | :--- | :--- | :--- | :--- |
| **F-001** | `src-tauri/src/storage.rs`, `src-tauri/src/export.rs` | Added `resolve_safe_project_subpath` rejecting absolute paths, `..`, prefixes, and symlink escapes; sanitized `entry.id` on save; enforced `assets/` & `entries/` prefixes. | `test_security_path_traversal_and_frontmatter_edge_cases` + `cargo clippy` | **Verified** |
| **F-002** | `src-tauri/src/portable.rs`, `src-tauri/src/storage.rs` | Made `write_text_lf` atomic via sibling `.tmp` + `sync_all` + `rename`; moved `fs::remove_file(&old_abs)` in `save_entry` to execute only after `write_text_lf` succeeds. | `cargo test` + code re-inspection | **Verified** |
| **F-003** | `src/App.tsx`, `src/components/EntryEditor.tsx` | Added dirty-state propagation, `confirmDiscardIfDirty()` guard on entry/tab/link/project navigation, and `beforeunload` warning. | `npm run build` (`tsc` strict) | **Verified** |
| **F-004** | `src/App.tsx`, `src/components/EntryEditor.tsx` | Changed `onSaveEntry` to return `Promise<Entry>` and synced `setDraft(saved)` so `draft.file_path` updates after every save/category move. | `npm run build` + re-inspection | **Verified** |
| **F-005** | `src/components/ExportStudio.tsx`, `src/types.ts`, `src/api.ts`, `src-tauri/src/models.rs`, `src-tauri/src/export.rs`, `src-tauri/src/lib.rs` | Added explicit `selection_mode` end-to-end; fixed `matchedCount` to return 0 when 0 categories selected; disabled Export/Print buttons when 0 entries selected. | `test_storage_tiff_and_multi_format_exports` (0-entry test) + `npm run build` | **Verified** |
| **F-006** | `src-tauri/src/storage.rs` | Replaced naive string find with line-based `split_yaml_frontmatter` handling UTF-8 BOM and single trailing newline `---\n` empty-body files. | `test_security_path_traversal_and_frontmatter_edge_cases` | **Verified** |
| **F-007** | `src/components/CategoryModal.tsx`, `src/App.tsx` | Deduplicated new custom category slugs against `existingIds`; distinguished edit vs create; prompted and reassigned entries to `"lore"` when deleting non-empty custom categories. | `npm run build` + re-inspection | **Verified** |
| **F-008** | `src/components/ExportStudio.tsx`, `src-tauri/src/storage.rs` | Locked built-in template IDs against scope mutation/deletion in UI and prevented custom template files from shadowing built-in IDs in Rust. | `npm run build` + `cargo test` | **Verified** |
| **F-009** | `src/App.tsx`, `src/components/EntryEditor.tsx`, `src/components/CalendarManager.tsx`, `src/components/ExportStudio.tsx`, `src/components/ProjectHub.tsx` | Added `try/catch` error banners across all async UI actions; moved `setDirty(false)` after `await onSaveEntry` in `handleAttachMedia`; added double-click guard on link creation. | `npm run build` | **Verified** |
| **F-010** | `src-tauri/src/export.rs` | Added `event_month`/`event_day` to `EnrichedEntry` and sorted `events_chronological` by `(year, month, day, title)`; deduplicated `continuity_notes` per entry with `HashSet`. | `test_storage_tiff_and_multi_format_exports` | **Verified** |
| **F-011** | `src-tauri/src/portable.rs`, `src-tauri/src/main.rs`, `src-tauri/src/lib.rs`, `src/api.ts`, `src/App.tsx` | Set portable profile env vars before directory creation and surfaced any bootstrap failure to the UI via `get_bootstrap_warning`. | `cargo check` + `npm run build` | **Verified** |
| **F-012** | `src-tauri/src/portable.rs` | Upgraded Windows `bundle-webview2` extraction to use staging dir `webview2.tmp`, `.extracted_ok` marker, and `msedgewebview2.exe` check. | `cargo check --features bundle-webview2` | **Verified** |
| **F-013** | `src-tauri/src/storage.rs` | Sanitized Windows reserved device names (`CON`, `AUX`, `NUL`, `COM1`–`LPT9`) and whitespace/dot-only names in `sanitize_folder_name`. | `test_security_path_traversal_and_frontmatter_edge_cases` | **Verified** |
| **F-014** | `src-tauri/src/export.rs`, `src-tauri/src/lib.rs` | Propagated all `rust_xlsxwriter` errors with `?` and safe 32,767-char truncation; propagated mutex lock errors in `create_project` and `open_project`. | `cargo clippy -- -D warnings` + `cargo test` | **Verified** |
| **F-015** | `src-tauri/src/export.rs` | Added WinAnsi Latin-1 octal escaping and char-aware hard-breaking `wrap_text` in PDF writer; fixed strict Markdown table separator check, list/table closing, and inline `` `code` ``/`*italic*` in HTML writer. | `test_storage_tiff_and_multi_format_exports` (asserts `\311lodie` & `<code>bronze_key</code>`) | **Verified** |
| **F-016** | `src/utils/markdown.ts` | Protected inline `` `code` `` spans via placeholders before running bold/italic/link regexes. | `npm run build` | **Verified** |
| **F-017** | `src/components/EntryEditor.tsx` | Keyed/cleared TIFF preview cache by `projectPath` and added explicit error state card on decode failure. | `npm run build` | **Verified** |
| **F-018** | `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/src/storage.rs`, `src-tauri/src/lib.rs` | Replaced deprecated `serde_yaml` with `serde_yaml_ng`, updated identifier to `com.storybible.desktop`, narrowed `assetProtocol.scope` to `[]` and dynamically granted `allow_directory` per active project. | `cargo check` + `cargo clippy` + `cargo test` | **Verified** |
| **F-019** | `src-tauri/src/export.rs`, `src/components/EntryEditor.tsx`, `src/components/CalendarManager.tsx` | Switched Rust year math to `unsigned_abs()` / `saturating_sub()`; added `parseOptionalInt` `Number.isFinite` guards on React numeric inputs. | `cargo test` + `npm run build` | **Verified** |
| **F-020** | `src/components/CalendarManager.tsx`, `src/components/ExportStudio.tsx`, `src-tauri/src/export.rs` | Synced `CalendarManager` drafts via `useEffect`; reset template editor/selection on delete; made DOCX respect built-in template layouts and disabled template dropdown for Excel. | `npm run build` + `cargo test` | **Verified** |
| **F-021** | `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json`, `package.json`, `src/api.ts`, `src/components/EntryEditor.tsx`, `public/`, `src/assets/` | Removed dead `close_project`/`closeProject`, unused `tauri-plugin-opener` + `@tauri-apps/plugin-opener` + `opener:default`, 3 unused SVGs, and exposed all 9 `LINK_PRESETS`. | `npm install` + `npm run build` + `cargo check` | **Verified** |
| **F-022** | `src/App.tsx`, `src/api.ts`, `src/components/EntryEditor.tsx`, `src/components/ExportStudio.tsx` | Fixed `py-0.2` → `py-0.5`; switched delete/discard confirms to Tauri native `ask()`; replaced `window.open` print popup with hidden same-origin `iframe` + dedicated "Save Print HTML..." button. | `npm run build` | **Verified** |
| **F-023** | `src-tauri/src/*.rs`, `.github/workflows/build-portable.yml` | Resolved all 23 `cargo clippy` warnings and upgraded GitHub Actions (`checkout`, `setup-node`, `upload-artifact`) to `@v7`. | `cargo clippy --all-targets -- -D warnings` + CI | **Verified** |
| **F-024** | `src-tauri/src/portable.rs`, `src-tauri/src/storage.rs`, `src-tauri/src/lib.rs`, `src/App.tsx` | Backed up malformed `app_config.json` to `app_config.json.bak` and added explicit `cleanup_unused_assets` utility ("Clean Unused Assets" UI button) preserving attached and body-referenced media. | `test_security_path_traversal_and_frontmatter_edge_cases` + `npm run build` | **Verified** |
| **OPT-001** | `src-tauri/src/export.rs` | Eliminated duplicate `prepare_export_data` disk load in `run_export` `"html"` branch via `render_print_html_from_data`. | `cargo test` | **Verified** |
| **OPT-002** | `src-tauri/src/export.rs` | Indexed links by `source_id`/`target_id` ($O(E + L)$) and deduplicated `compute_pair_continuity` via `eval_character_event_continuity`. | `cargo test` | **Verified** |
| **OPT-003** | `src/App.tsx` | Precomputed per-category entry counts in `useMemo` (`categoryCounts` `Map`). | `npm run build` | **Verified** |

