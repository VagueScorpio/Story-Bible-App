use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Cursor;
use std::path::Path;

use base64::Engine;
use docx_rs::{
    AlignmentType, Docx, Paragraph, Pic, Run, Table, TableCell, TableRow, WidthType,
};
use image::ImageFormat;
use rust_xlsxwriter::{Color, Format, FormatAlign, Workbook, Worksheet, XlsxError};
use serde::Serialize;
use tera::{Context, Tera};

use crate::models::{
    CalendarDef, Entry, ExportRequest, ExportResult, ExportTemplate, LinkItem, ProjectMeta,
};
use crate::portable::write_text_lf;
use crate::storage::{
    load_all_entries, load_all_templates, read_calendars, read_links, read_project_meta,
    resolve_safe_project_subpath,
};

const EXCEL_MAX_CELL_CHARS: usize = 32_767;

#[derive(Debug, Clone, Serialize)]
pub struct ResolvedLink {
    pub other_id: String,
    pub other_title: String,
    pub other_category: String,
    pub label: String,
    pub reverse_label: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ContinuityNote {
    pub other_id: String,
    pub other_title: String,
    pub calendar_name: String,
    pub event_year: i64,
    pub age: i64,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EnrichedEntry {
    pub id: String,
    pub title: String,
    pub category: String,
    pub category_name: String,
    pub summary: String,
    pub tags: Vec<String>,
    pub character_tier: String,
    pub birth_year: Option<i64>,
    pub death_year: Option<i64>,
    pub birth_display: String,
    pub death_display: String,
    pub calendar_name: String,
    pub event_year: Option<i64>,
    pub event_month: Option<u32>,
    pub event_day: Option<u32>,
    pub formatted_date: String,
    pub time_elapsed: String,
    pub custom_fields: Vec<crate::models::CustomField>,
    pub attachments: Vec<crate::models::MediaAttachment>,
    pub body: String,
    pub updated_at: String,
    pub outgoing_links: Vec<ResolvedLink>,
    pub incoming_links: Vec<ResolvedLink>,
    pub continuity_notes: Vec<ContinuityNote>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EnrichedLink {
    pub source_id: String,
    pub source_title: String,
    pub source_category: String,
    pub target_id: String,
    pub target_title: String,
    pub target_category: String,
    pub forward_label: String,
    pub reverse_label: String,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct CategoryGroup {
    pub id: String,
    pub name: String,
    pub entries: Vec<EnrichedEntry>,
}

pub fn builtin_templates() -> Vec<ExportTemplate> {
    vec![
        ExportTemplate {
            id: "full-story-bible".to_string(),
            name: "Full Story Bible".to_string(),
            description: "Complete structured reference covering project metadata, calendars, all selected categories, relationships, and continuity notes.".to_string(),
            scope: "builtin".to_string(),
            body: r#"# {{ project.title }}
{% if project.author %}**Author:** {{ project.author }}  
{% endif %}**Generated:** {{ generated_at }}

{% if project.description %}> {{ project.description }}

{% endif %}---

## Table of Contents
{% for group in categories_grouped %}- **{{ group.name }}** ({{ group.entries | length }})
{% endfor %}
---
{% for group in categories_grouped %}
## {{ group.name }}
{% for entry in group.entries %}
### {{ entry.title }}
{% if entry.summary %}*{{ entry.summary }}*

{% endif %}{% if entry.character_tier %}- **Character Tier:** {{ entry.character_tier }}
{% endif %}{% if entry.formatted_date %}- **Date:** {{ entry.formatted_date }}{% if entry.calendar_name %} ({{ entry.calendar_name }}){% endif %}
{% endif %}{% if entry.time_elapsed %}- **Time Elapsed:** {{ entry.time_elapsed }}
{% endif %}{% if entry.birth_display or entry.death_display %}- **Lifespan:** {{ entry.birth_display | default(value="?") }}{% if entry.death_display %} – {{ entry.death_display }}{% endif %}
{% endif %}{% if entry.tags | length > 0 %}- **Tags:** {{ entry.tags | join(sep=", ") }}
{% endif %}{% for field in entry.custom_fields %}{% if field.value %}- **{{ field.key }}:** {{ field.value }}
{% endif %}{% endfor %}
{% if entry.body %}
{{ entry.body }}
{% endif %}
{% if entry.outgoing_links | length > 0 or entry.incoming_links | length > 0 %}
#### Relationships
{% for link in entry.outgoing_links %}- **{{ link.label }}** → {{ link.other_title }} ({{ link.other_category }}){% if link.notes %} — *{{ link.notes }}*{% endif %}
{% endfor %}{% for link in entry.incoming_links %}- **{{ link.label }}** ← {{ link.other_title }} ({{ link.other_category }}){% if link.notes %} — *{{ link.notes }}*{% endif %}
{% endfor %}{% endif %}{% if entry.continuity_notes | length > 0 %}
#### Continuity & Age Tracking
{% for note in entry.continuity_notes %}- **{{ note.other_title }}** (Year {{ note.event_year }}, {{ note.calendar_name }}): Age {{ note.age }}{% if note.warning %} — **WARNING: {{ note.warning }}**{% endif %}
{% endfor %}{% endif %}{% if entry.attachments | length > 0 %}
#### Attachments
{% for att in entry.attachments %}- {{ att.filename }} (`{{ att.path }}`){% if att.caption %} — {{ att.caption }}{% endif %}
{% endfor %}{% endif %}
---
{% endfor %}{% endfor %}"#
                .to_string(),
        },
        ExportTemplate {
            id: "formatted-character-sketch".to_string(),
            name: "Formatted Character Sketch".to_string(),
            description: "Focused dossier layout for characters with tier, lifespan, custom attributes, relationships, timeline ages, and biography.".to_string(),
            scope: "builtin".to_string(),
            body: r#"# {{ project.title }} — Character Dossiers
{% if project.author %}*By {{ project.author }}*  
{% endif %}*Exported {{ generated_at }}*

---
{% for entry in characters %}
## {{ entry.title }}{% if entry.character_tier %} [{{ entry.character_tier }}]{% endif %}

{% if entry.summary %}> {{ entry.summary }}

{% endif %}| Attribute | Details |
| :--- | :--- |
| **Category** | {{ entry.category_name }} |
{% if entry.character_tier %}| **Tier** | {{ entry.character_tier }} |
{% endif %}{% if entry.birth_display or entry.death_display %}| **Lifespan** | {{ entry.birth_display | default(value="Unknown") }}{% if entry.death_display %} – {{ entry.death_display }}{% endif %} |
{% endif %}{% if entry.tags | length > 0 %}| **Tags** | {{ entry.tags | join(sep=", ") }} |
{% endif %}{% for field in entry.custom_fields %}{% if field.value %}| **{{ field.key }}** | {{ field.value }} |
{% endif %}{% endfor %}

{% if entry.body %}### Biography & Notes
{{ entry.body }}
{% endif %}
{% if entry.outgoing_links | length > 0 or entry.incoming_links | length > 0 %}### Key Relationships
{% for link in entry.outgoing_links %}- **{{ link.label }}:** {{ link.other_title }}{% if link.notes %} ({{ link.notes }}){% endif %}
{% endfor %}{% for link in entry.incoming_links %}- **{{ link.label }}:** {{ link.other_title }}{% if link.notes %} ({{ link.notes }}){% endif %}
{% endfor %}{% endif %}
{% if entry.continuity_notes | length > 0 %}### Timeline Appearances & Ages
{% for note in entry.continuity_notes %}- **{{ note.other_title }}** (Year {{ note.event_year }}): Age **{{ note.age }}**{% if note.warning %} — *Continuity Alert: {{ note.warning }}*{% endif %}
{% endfor %}{% endif %}
---
{% else %}*No character entries matched the current selection.*
{% endfor %}"#
                .to_string(),
        },
        ExportTemplate {
            id: "chronological-event-log".to_string(),
            name: "Chronological Event Log".to_string(),
            description: "Timeline-ordered log of events with structured/fuzzy dates, manual time-elapsed intervals, linked characters, ages, and continuity flags.".to_string(),
            scope: "builtin".to_string(),
            body: r#"# {{ project.title }} — Chronological Event Log
{% if project.author %}*By {{ project.author }}*  
{% endif %}*Exported {{ generated_at }}*

---
{% for ev in events_chronological %}
{% if ev.time_elapsed %}*[ ⏱ {{ ev.time_elapsed }} ]*

{% endif %}## {{ ev.formatted_date | default(value="Undated") }} — {{ ev.title }}
{% if ev.calendar_name %}**Calendar:** {{ ev.calendar_name }}  
{% endif %}{% if ev.summary %}*{{ ev.summary }}*

{% endif %}{% for field in ev.custom_fields %}{% if field.value %}- **{{ field.key }}:** {{ field.value }}
{% endif %}{% endfor %}
{% if ev.body %}
{{ ev.body }}
{% endif %}
{% if ev.continuity_notes | length > 0 %}
**Characters Present & Ages:**
{% for note in ev.continuity_notes %}- {{ note.other_title }} — Age {{ note.age }}{% if note.warning %} (**⚠ {{ note.warning }}**){% endif %}
{% endfor %}{% endif %}
{% if ev.outgoing_links | length > 0 or ev.incoming_links | length > 0 %}
**Related Entries:**
{% for link in ev.outgoing_links %}- {{ link.label }}: {{ link.other_title }}
{% endfor %}{% for link in ev.incoming_links %}- {{ link.label }}: {{ link.other_title }}
{% endfor %}{% endif %}
---
{% else %}*No event entries matched the current selection.*
{% endfor %}"#
                .to_string(),
        },
    ]
}

fn format_entry_date(entry: &Entry, calendars: &[CalendarDef]) -> String {
    let Some(date) = &entry.date else {
        return String::new();
    };
    if !date.display_text.trim().is_empty() {
        return date.display_text.trim().to_string();
    }
    let cal = date
        .calendar_id
        .as_deref()
        .and_then(|cid| calendars.iter().find(|c| c.id == cid));
    let mut parts = Vec::new();
    if let Some(m) = date.month {
        let month_name = cal
            .and_then(|c| c.months.get((m.saturating_sub(1)) as usize))
            .map(|md| md.name.clone())
            .unwrap_or_else(|| format!("Month {}", m));
        if let Some(d) = date.day {
            parts.push(format!("{} {}", month_name, d));
        } else {
            parts.push(month_name);
        }
    }
    if let Some(y) = date.year {
        if let Some(era_id) = &date.era_id {
            if let Some(era) = cal.and_then(|c| c.eras.iter().find(|e| &e.id == era_id)) {
                parts.push(format!("{} {}", y.unsigned_abs(), era.abbreviation));
            } else {
                parts.push(format!("Year {}", y));
            }
        } else if cal.map(|c| c.kind == "gregorian").unwrap_or(false) {
            if y < 0 {
                parts.push(format!("{} BCE", y.unsigned_abs()));
            } else {
                parts.push(format!("{} CE", y));
            }
        } else {
            parts.push(format!("Year {}", y));
        }
    }
    parts.join(", ")
}

fn filter_entries(
    all_entries: &[Entry],
    selection_mode: Option<&str>,
    selected_categories: &[String],
    selected_entry_ids: &[String],
) -> Vec<Entry> {
    match selection_mode {
        Some("entries") => {
            let id_set: HashSet<&str> = selected_entry_ids.iter().map(|s| s.as_str()).collect();
            return all_entries
                .iter()
                .filter(|e| id_set.contains(e.id.as_str()))
                .cloned()
                .collect();
        }
        Some("categories") => {
            let cat_set: HashSet<&str> = selected_categories.iter().map(|s| s.as_str()).collect();
            return all_entries
                .iter()
                .filter(|e| cat_set.contains(e.category.as_str()))
                .cloned()
                .collect();
        }
        _ => {}
    }

    if !selected_entry_ids.is_empty() {
        let id_set: HashSet<&str> = selected_entry_ids.iter().map(|s| s.as_str()).collect();
        return all_entries
            .iter()
            .filter(|e| id_set.contains(e.id.as_str()))
            .cloned()
            .collect();
    }
    if !selected_categories.is_empty() {
        let cat_set: HashSet<&str> = selected_categories.iter().map(|s| s.as_str()).collect();
        return all_entries
            .iter()
            .filter(|e| cat_set.contains(e.category.as_str()))
            .cloned()
            .collect();
    }
    all_entries.to_vec()
}

struct PreparedExportData {
    meta: ProjectMeta,
    calendars: Vec<CalendarDef>,
    entries: Vec<EnrichedEntry>,
    characters: Vec<EnrichedEntry>,
    events_chronological: Vec<EnrichedEntry>,
    categories_grouped: Vec<CategoryGroup>,
    links: Vec<EnrichedLink>,
    generated_at: String,
}

fn prepare_export_data(
    project_path: &Path,
    selection_mode: Option<&str>,
    selected_categories: &[String],
    selected_entry_ids: &[String],
) -> Result<PreparedExportData, String> {
    let meta = read_project_meta(project_path)?;
    let calendars = read_calendars(project_path)?;
    let all_entries = load_all_entries(project_path)?;
    let all_links = read_links(project_path)?;

    let cat_map: HashMap<&str, &str> = meta
        .categories
        .iter()
        .map(|c| (c.id.as_str(), c.name.as_str()))
        .collect();
    let cal_map: HashMap<&str, &str> = calendars
        .iter()
        .map(|c| (c.id.as_str(), c.name.as_str()))
        .collect();
    let entry_map: HashMap<&str, &Entry> = all_entries.iter().map(|e| (e.id.as_str(), e)).collect();

    // Index links by source_id and target_id for O(E + L) lookup
    let mut outgoing_index: HashMap<&str, Vec<&LinkItem>> = HashMap::new();
    let mut incoming_index: HashMap<&str, Vec<&LinkItem>> = HashMap::new();
    for link in &all_links {
        outgoing_index
            .entry(link.source_id.as_str())
            .or_default()
            .push(link);
        incoming_index
            .entry(link.target_id.as_str())
            .or_default()
            .push(link);
    }

    let filtered = filter_entries(
        &all_entries,
        selection_mode,
        selected_categories,
        selected_entry_ids,
    );

    let enriched: Vec<EnrichedEntry> = filtered
        .iter()
        .map(|e| {
            let category_name = cat_map
                .get(e.category.as_str())
                .copied()
                .unwrap_or(e.category.as_str())
                .to_string();
            let cal_id = e
                .date
                .as_ref()
                .and_then(|d| d.calendar_id.as_deref())
                .or_else(|| e.lifespan.as_ref().and_then(|l| l.calendar_id.as_deref()));
            let calendar_name = cal_id
                .and_then(|cid| cal_map.get(cid).copied())
                .unwrap_or("")
                .to_string();

            let mut outgoing = Vec::new();
            let mut incoming = Vec::new();
            let mut continuity_notes = Vec::new();
            let mut seen_continuity: HashSet<(&str, &str)> = HashSet::new();

            if let Some(out_links) = outgoing_index.get(e.id.as_str()) {
                for link in out_links {
                    if let Some(other) = entry_map.get(link.target_id.as_str()) {
                        outgoing.push(ResolvedLink {
                            other_id: other.id.clone(),
                            other_title: other.title.clone(),
                            other_category: cat_map
                                .get(other.category.as_str())
                                .copied()
                                .unwrap_or(other.category.as_str())
                                .to_string(),
                            label: link.forward_label.clone(),
                            reverse_label: link.reverse_label.clone(),
                            notes: link.notes.clone(),
                        });
                        if let Some((pair_key, note)) =
                            compute_pair_continuity(e, other, &cal_map)
                            && seen_continuity.insert(pair_key)
                        {
                            continuity_notes.push(note);
                        }
                    }
                }
            }

            if let Some(in_links) = incoming_index.get(e.id.as_str()) {
                for link in in_links {
                    if let Some(other) = entry_map.get(link.source_id.as_str()) {
                        incoming.push(ResolvedLink {
                            other_id: other.id.clone(),
                            other_title: other.title.clone(),
                            other_category: cat_map
                                .get(other.category.as_str())
                                .copied()
                                .unwrap_or(other.category.as_str())
                                .to_string(),
                            label: link.reverse_label.clone(),
                            reverse_label: link.forward_label.clone(),
                            notes: link.notes.clone(),
                        });
                        if let Some((pair_key, note)) =
                            compute_pair_continuity(e, other, &cal_map)
                            && seen_continuity.insert(pair_key)
                        {
                            continuity_notes.push(note);
                        }
                    }
                }
            }

            continuity_notes.sort_by_key(|n| n.event_year);

            let birth_year = e.lifespan.as_ref().and_then(|l| l.birth_year);
            let death_year = e.lifespan.as_ref().and_then(|l| l.death_year);
            let birth_display = e
                .lifespan
                .as_ref()
                .map(|l| {
                    if !l.birth_display.trim().is_empty() {
                        l.birth_display.clone()
                    } else if let Some(by) = l.birth_year {
                        format!("Year {}", by)
                    } else {
                        String::new()
                    }
                })
                .unwrap_or_default();
            let death_display = e
                .lifespan
                .as_ref()
                .map(|l| {
                    if !l.death_display.trim().is_empty() {
                        l.death_display.clone()
                    } else if let Some(dy) = l.death_year {
                        format!("Year {}", dy)
                    } else {
                        String::new()
                    }
                })
                .unwrap_or_default();

            EnrichedEntry {
                id: e.id.clone(),
                title: e.title.clone(),
                category: e.category.clone(),
                category_name,
                summary: e.summary.clone(),
                tags: e.tags.clone(),
                character_tier: e.character_tier.clone().unwrap_or_default(),
                birth_year,
                death_year,
                birth_display,
                death_display,
                calendar_name,
                event_year: e.date.as_ref().and_then(|d| d.year),
                event_month: e.date.as_ref().and_then(|d| d.month),
                event_day: e.date.as_ref().and_then(|d| d.day),
                formatted_date: format_entry_date(e, &calendars),
                time_elapsed: e
                    .date
                    .as_ref()
                    .map(|d| d.time_elapsed.clone())
                    .unwrap_or_default(),
                custom_fields: e.custom_fields.clone(),
                attachments: e.attachments.clone(),
                body: e.body.clone(),
                updated_at: e.updated_at.clone(),
                outgoing_links: outgoing,
                incoming_links: incoming,
                continuity_notes,
            }
        })
        .collect();

    // Characters sorted by tier then title
    let mut characters: Vec<EnrichedEntry> = enriched
        .iter()
        .filter(|e| e.category == "characters" || !e.character_tier.is_empty())
        .cloned()
        .collect();
    characters.sort_by(|a, b| {
        let rank = |t: &str| match t {
            "Main" => 0,
            "Secondary" => 1,
            "Peripheral" => 2,
            _ => 3,
        };
        rank(&a.character_tier)
            .cmp(&rank(&b.character_tier))
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });

    // Events sorted chronologically by (year, month, day, title) — matching frontend compareEntryDates
    let mut events_chronological: Vec<EnrichedEntry> = enriched
        .iter()
        .filter(|e| e.category == "events" || e.event_year.is_some() || !e.formatted_date.is_empty())
        .cloned()
        .collect();
    events_chronological.sort_by(|a, b| {
        a.event_year
            .unwrap_or(i64::MAX)
            .cmp(&b.event_year.unwrap_or(i64::MAX))
            .then_with(|| a.event_month.unwrap_or(0).cmp(&b.event_month.unwrap_or(0)))
            .then_with(|| a.event_day.unwrap_or(0).cmp(&b.event_day.unwrap_or(0)))
            .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
    });

    // Grouped by category in project category order
    let mut categories_grouped = Vec::new();
    for cat in &meta.categories {
        let mut group_entries: Vec<EnrichedEntry> = enriched
            .iter()
            .filter(|e| e.category == cat.id)
            .cloned()
            .collect();
        if !group_entries.is_empty() {
            group_entries.sort_by_key(|e| e.title.to_lowercase());
            categories_grouped.push(CategoryGroup {
                id: cat.id.clone(),
                name: cat.name.clone(),
                entries: group_entries,
            });
        }
    }

    // Include any uncategorized / custom orphan categories
    let known_ids: HashSet<&str> = meta.categories.iter().map(|c| c.id.as_str()).collect();
    let orphan_entries: Vec<EnrichedEntry> = enriched
        .iter()
        .filter(|e| !known_ids.contains(e.category.as_str()))
        .cloned()
        .collect();
    if !orphan_entries.is_empty() {
        categories_grouped.push(CategoryGroup {
            id: "other".to_string(),
            name: "Other".to_string(),
            entries: orphan_entries,
        });
    }

    let selected_id_set: HashSet<&str> = enriched.iter().map(|e| e.id.as_str()).collect();
    let links: Vec<EnrichedLink> = all_links
        .iter()
        .filter(|l| {
            selected_id_set.contains(l.source_id.as_str())
                || selected_id_set.contains(l.target_id.as_str())
        })
        .filter_map(|l| {
            let src = entry_map.get(l.source_id.as_str())?;
            let dst = entry_map.get(l.target_id.as_str())?;
            Some(EnrichedLink {
                source_id: src.id.clone(),
                source_title: src.title.clone(),
                source_category: cat_map
                    .get(src.category.as_str())
                    .copied()
                    .unwrap_or(src.category.as_str())
                    .to_string(),
                target_id: dst.id.clone(),
                target_title: dst.title.clone(),
                target_category: cat_map
                    .get(dst.category.as_str())
                    .copied()
                    .unwrap_or(dst.category.as_str())
                    .to_string(),
                forward_label: l.forward_label.clone(),
                reverse_label: l.reverse_label.clone(),
                notes: l.notes.clone(),
            })
        })
        .collect();

    Ok(PreparedExportData {
        meta,
        calendars,
        entries: enriched,
        characters,
        events_chronological,
        categories_grouped,
        links,
        generated_at: chrono::Utc::now().format("%Y-%m-%d %H:%M UTC").to_string(),
    })
}

fn eval_character_event_continuity<'a>(
    char_entry: &'a Entry,
    event_entry: &'a Entry,
    other_for_note: &'a Entry,
    cal_map: &HashMap<&str, &str>,
) -> Option<((&'a str, &'a str), ContinuityNote)> {
    let life = char_entry.lifespan.as_ref()?;
    let ev_date = event_entry.date.as_ref()?;
    let (Some(birth_y), Some(ev_y), Some(c1), Some(c2)) = (
        life.birth_year,
        ev_date.year,
        life.calendar_id.as_deref(),
        ev_date.calendar_id.as_deref(),
    ) else {
        return None;
    };
    if c1 != c2 {
        return None;
    }

    let age = ev_y.saturating_sub(birth_y);
    let warning = if ev_y < birth_y {
        Some(format!(
            "{} appears {} year(s) before birth (Year {})",
            char_entry.title,
            birth_y.saturating_sub(ev_y),
            birth_y
        ))
    } else if let Some(death_y) = life.death_year
        && ev_y > death_y
    {
        Some(format!(
            "{} appears {} year(s) after death (Year {})",
            char_entry.title,
            ev_y.saturating_sub(death_y),
            death_y
        ))
    } else {
        None
    };

    Some((
        (char_entry.id.as_str(), event_entry.id.as_str()),
        ContinuityNote {
            other_id: other_for_note.id.clone(),
            other_title: other_for_note.title.clone(),
            calendar_name: cal_map.get(c1).copied().unwrap_or(c1).to_string(),
            event_year: ev_y,
            age,
            warning,
        },
    ))
}

fn compute_pair_continuity<'a>(
    current: &'a Entry,
    other: &'a Entry,
    cal_map: &HashMap<&str, &str>,
) -> Option<((&'a str, &'a str), ContinuityNote)> {
    eval_character_event_continuity(current, other, other, cal_map)
        .or_else(|| eval_character_event_continuity(other, current, other, cal_map))
}

fn render_with_tera(template_body: &str, data: &PreparedExportData) -> Result<String, String> {
    let mut tera = Tera::default();
    tera.add_raw_template("export", template_body)
        .map_err(|e| format!("Template syntax error: {}", e))?;

    let mut ctx = Context::new();
    ctx.insert("project", &data.meta);
    ctx.insert("calendars", &data.calendars);
    ctx.insert("entries", &data.entries);
    ctx.insert("characters", &data.characters);
    ctx.insert("events_chronological", &data.events_chronological);
    ctx.insert("categories_grouped", &data.categories_grouped);
    ctx.insert("links", &data.links);
    ctx.insert("generated_at", &data.generated_at);

    tera.render("export", &ctx)
        .map_err(|e| format!("Template render error: {}", e))
}

pub fn preview_template(
    project_path: &Path,
    template_body: &str,
    selection_mode: Option<&str>,
    selected_categories: &[String],
    selected_entry_ids: &[String],
) -> Result<String, String> {
    let data = prepare_export_data(
        project_path,
        selection_mode,
        selected_categories,
        selected_entry_ids,
    )?;
    render_with_tera(template_body, &data)
}

fn render_print_html_from_data(
    project_path: &Path,
    data: &PreparedExportData,
    tpl: &ExportTemplate,
    include_images: bool,
) -> Result<String, String> {
    let rendered_md = render_with_tera(&tpl.body, data)?;
    let html_body = simple_markdown_to_html(&rendered_md);

    let mut images_html = String::new();
    if include_images {
        let mut items = Vec::new();
        for entry in &data.entries {
            for att in &entry.attachments {
                if (att.media_type == "image" || att.media_type == "tiff")
                    && let Ok(png_bytes) = load_image_as_png_bytes(project_path, &att.path, 900)
                {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(png_bytes);
                    items.push(format!(
                        "<figure><img src=\"data:image/png;base64,{}\" alt=\"{}\" /><figcaption><strong>{}</strong>{}{}</figcaption></figure>",
                        b64,
                        escape_html(&att.filename),
                        escape_html(&entry.title),
                        if att.caption.is_empty() { "" } else { " — " },
                        escape_html(&att.caption)
                    ));
                }
            }
        }
        if !items.is_empty() {
            images_html = format!(
                "<section class=\"media-gallery\"><h2>Visual Reference Gallery</h2><div class=\"gallery-grid\">{}</div></section>",
                items.join("\n")
            );
        }
    }

    Ok(format!(
        r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>{title} — Story Bible Export</title>
<style>
  @page {{ size: letter; margin: 0.75in; }}
  body {{ font-family: Georgia, "Times New Roman", serif; color: #18181b; line-height: 1.55; max-width: 820px; margin: 0 auto; padding: 24px; }}
  h1, h2, h3, h4 {{ font-family: system-ui, -apple-system, sans-serif; color: #111827; page-break-after: avoid; }}
  h1 {{ font-size: 26px; border-bottom: 2px solid #4f46e5; padding-bottom: 8px; margin-bottom: 14px; }}
  h2 {{ font-size: 19px; border-bottom: 1px solid #d4d4d8; padding-bottom: 4px; margin-top: 26px; }}
  h3 {{ font-size: 15px; margin-top: 18px; color: #312e81; }}
  blockquote {{ border-left: 3px solid #6366f1; margin: 12px 0; padding: 4px 14px; color: #3f3f46; background: #f8fafc; }}
  table {{ width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px; }}
  th, td {{ border: 1px solid #d4d4d8; padding: 6px 10px; text-align: left; }}
  th {{ background: #eef2ff; font-family: system-ui, sans-serif; }}
  hr {{ border: none; border-top: 1px solid #e4e4e7; margin: 18px 0; }}
  code {{ background: #f4f4f5; padding: 1px 4px; border-radius: 3px; font-size: 0.9em; }}
  .gallery-grid {{ display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }}
  figure {{ margin: 0; border: 1px solid #e4e4e7; padding: 8px; break-inside: avoid; }}
  figure img {{ max-width: 100%; height: auto; display: block; margin: 0 auto; }}
  figcaption {{ font-family: system-ui, sans-serif; font-size: 12px; color: #52525b; margin-top: 6px; }}
</style>
</head>
<body>
{body}
{images}
</body>
</html>"#,
        title = escape_html(&data.meta.title),
        body = html_body,
        images = images_html
    ))
}

pub fn render_print_html(
    project_path: &Path,
    template_id: &str,
    selection_mode: Option<&str>,
    selected_categories: &[String],
    selected_entry_ids: &[String],
    include_images: bool,
) -> Result<String, String> {
    let data = prepare_export_data(
        project_path,
        selection_mode,
        selected_categories,
        selected_entry_ids,
    )?;
    let templates = load_all_templates(project_path);
    let tpl = templates
        .iter()
        .find(|t| t.id == template_id)
        .or_else(|| templates.first())
        .ok_or_else(|| "No export template found".to_string())?;

    render_print_html_from_data(project_path, &data, tpl, include_images)
}

pub fn run_export(project_path: &Path, req: &ExportRequest) -> Result<ExportResult, String> {
    let data = prepare_export_data(
        project_path,
        req.selection_mode.as_deref(),
        &req.selected_categories,
        &req.selected_entry_ids,
    )?;
    let templates = load_all_templates(project_path);
    let tpl = templates
        .iter()
        .find(|t| t.id == req.template_id)
        .or_else(|| templates.first())
        .ok_or_else(|| "No export template found".to_string())?;

    let out_path = Path::new(&req.output_path);
    if let Some(parent) = out_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create export directory: {}", e))?;
    }

    match req.format.as_str() {
        "markdown" | "md" => {
            let rendered = render_with_tera(&tpl.body, &data)?;
            write_text_lf(out_path, &rendered)?;
        }
        "html" => {
            let html = render_print_html_from_data(project_path, &data, tpl, req.include_images)?;
            write_text_lf(out_path, &html)?;
        }
        "docx" => {
            export_docx(
                project_path,
                out_path,
                &data,
                &req.template_id,
                req.include_images,
            )?;
        }
        "xlsx" => {
            export_xlsx(out_path, &data, &req.excel_mode)?;
        }
        "pdf" => {
            let rendered = render_with_tera(&tpl.body, &data)?;
            export_pure_rust_pdf(out_path, &data.meta.title, &rendered)?;
        }
        other => {
            return Err(format!("Unsupported export format: {}", other));
        }
    }

    Ok(ExportResult {
        output_path: req.output_path.clone(),
        format: req.format.clone(),
        entry_count: data.entries.len(),
        message: format!(
            "Exported {} entries as {} to {}",
            data.entries.len(),
            req.format.to_uppercase(),
            req.output_path
        ),
    })
}

fn load_image_as_png_bytes(
    project_path: &Path,
    rel_path: &str,
    max_dim: u32,
) -> Result<Vec<u8>, String> {
    let abs = resolve_safe_project_subpath(project_path, rel_path, Some("assets/"))?;
    let img = image::open(&abs).map_err(|e| format!("Image open error: {}", e))?;
    let resized = if img.width() > max_dim || img.height() > max_dim {
        img.thumbnail(max_dim, max_dim)
    } else {
        img
    };
    let mut cursor = Cursor::new(Vec::new());
    resized
        .write_to(&mut cursor, ImageFormat::Png)
        .map_err(|e| format!("PNG encode error: {}", e))?;
    Ok(cursor.into_inner())
}

fn export_docx(
    project_path: &Path,
    output_path: &Path,
    data: &PreparedExportData,
    template_id: &str,
    include_images: bool,
) -> Result<(), String> {
    let mut docx = Docx::new();

    let subtitle_suffix = match template_id {
        "formatted-character-sketch" => " — Character Dossiers",
        "chronological-event-log" => " — Chronological Event Log",
        _ => "",
    };

    // Title Banner
    docx = docx.add_paragraph(
        Paragraph::new().align(AlignmentType::Center).add_run(
            Run::new()
                .add_text(format!("{}{}", data.meta.title, subtitle_suffix))
                .bold()
                .size(52)
                .color("1E1B4B"),
        ),
    );
    if !data.meta.author.is_empty() {
        docx = docx.add_paragraph(
            Paragraph::new().align(AlignmentType::Center).add_run(
                Run::new()
                    .add_text(format!("By {}", data.meta.author))
                    .italic()
                    .size(24)
                    .color("4B5563"),
            ),
        );
    }
    if !data.meta.description.is_empty() {
        docx = docx.add_paragraph(
            Paragraph::new().align(AlignmentType::Center).add_run(
                Run::new()
                    .add_text(&data.meta.description)
                    .size(22)
                    .color("374151"),
            ),
        );
    }
    docx = docx.add_paragraph(
        Paragraph::new().align(AlignmentType::Center).add_run(
            Run::new()
                .add_text(format!("Generated {}", data.generated_at))
                .size(18)
                .color("6B7280"),
        ),
    );
    docx = docx.add_paragraph(Paragraph::new());

    // Build section groups according to selected built-in template mode
    let groups: Vec<CategoryGroup> = match template_id {
        "formatted-character-sketch" => vec![CategoryGroup {
            id: "characters".to_string(),
            name: "Characters".to_string(),
            entries: data.characters.clone(),
        }],
        "chronological-event-log" => vec![CategoryGroup {
            id: "events".to_string(),
            name: "Chronological Event Log".to_string(),
            entries: data.events_chronological.clone(),
        }],
        _ => data.categories_grouped.clone(),
    };

    for group in &groups {
        docx = docx.add_paragraph(
            Paragraph::new().add_run(
                Run::new()
                    .add_text(&group.name)
                    .bold()
                    .size(36)
                    .color("312E81"),
            ),
        );

        for entry in &group.entries {
            if template_id == "chronological-event-log" && !entry.time_elapsed.is_empty() {
                docx = docx.add_paragraph(
                    Paragraph::new().add_run(
                        Run::new()
                            .add_text(format!("[ {} ]", entry.time_elapsed))
                            .italic()
                            .size(20)
                            .color("B45309"),
                    ),
                );
            }

            docx = docx.add_paragraph(
                Paragraph::new().add_run(
                    Run::new()
                        .add_text(&entry.title)
                        .bold()
                        .size(28)
                        .color("111827"),
                ),
            );

            if !entry.summary.is_empty() {
                docx = docx.add_paragraph(
                    Paragraph::new().add_run(
                        Run::new()
                            .add_text(&entry.summary)
                            .italic()
                            .size(21)
                            .color("4B5563"),
                    ),
                );
            }

            // Metadata table
            let mut rows: Vec<TableRow> = Vec::new();
            let push_meta_row = |rows: &mut Vec<TableRow>, label: &str, val: &str| {
                if !val.trim().is_empty() {
                    rows.push(TableRow::new(vec![
                        TableCell::new()
                            .width(2600, WidthType::Dxa)
                            .add_paragraph(
                                Paragraph::new().add_run(
                                    Run::new().add_text(label).bold().size(20).color("1F2937"),
                                ),
                            ),
                        TableCell::new()
                            .width(6400, WidthType::Dxa)
                            .add_paragraph(
                                Paragraph::new().add_run(Run::new().add_text(val).size(20)),
                            ),
                    ]));
                }
            };

            push_meta_row(&mut rows, "Category", &entry.category_name);
            push_meta_row(&mut rows, "Character Tier", &entry.character_tier);
            if !entry.formatted_date.is_empty() {
                let d_str = if entry.calendar_name.is_empty() {
                    entry.formatted_date.clone()
                } else {
                    format!("{} ({})", entry.formatted_date, entry.calendar_name)
                };
                push_meta_row(&mut rows, "Date", &d_str);
            }
            push_meta_row(&mut rows, "Time Elapsed", &entry.time_elapsed);
            if !entry.birth_display.is_empty() || !entry.death_display.is_empty() {
                let life = if entry.death_display.is_empty() {
                    format!("Born {}", entry.birth_display)
                } else {
                    format!("{} – {}", entry.birth_display, entry.death_display)
                };
                push_meta_row(&mut rows, "Lifespan", &life);
            }
            if !entry.tags.is_empty() {
                push_meta_row(&mut rows, "Tags", &entry.tags.join(", "));
            }
            for cf in &entry.custom_fields {
                push_meta_row(&mut rows, &cf.key, &cf.value);
            }

            if !rows.is_empty() {
                docx = docx.add_table(Table::new(rows));
                docx = docx.add_paragraph(Paragraph::new());
            }

            // Markdown Body paragraphs
            for line in entry.body.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Some(h) = trimmed.strip_prefix("### ") {
                    docx = docx.add_paragraph(
                        Paragraph::new()
                            .add_run(Run::new().add_text(h).bold().size(23).color("374151")),
                    );
                } else if let Some(h) = trimmed.strip_prefix("## ") {
                    docx = docx.add_paragraph(
                        Paragraph::new()
                            .add_run(Run::new().add_text(h).bold().size(25).color("1F2937")),
                    );
                } else if let Some(h) = trimmed.strip_prefix("# ") {
                    docx = docx.add_paragraph(
                        Paragraph::new()
                            .add_run(Run::new().add_text(h).bold().size(26).color("111827")),
                    );
                } else if let Some(b) = trimmed
                    .strip_prefix("- ")
                    .or_else(|| trimmed.strip_prefix("* "))
                {
                    docx = docx.add_paragraph(
                        Paragraph::new().add_run(Run::new().add_text(format!("• {}", b)).size(21)),
                    );
                } else if let Some(q) = trimmed.strip_prefix("> ") {
                    docx = docx.add_paragraph(
                        Paragraph::new()
                            .add_run(Run::new().add_text(q).italic().size(21).color("4B5563")),
                    );
                } else {
                    docx = docx.add_paragraph(
                        Paragraph::new().add_run(Run::new().add_text(trimmed).size(21)),
                    );
                }
            }

            // Relationships
            if !entry.outgoing_links.is_empty() || !entry.incoming_links.is_empty() {
                docx = docx.add_paragraph(
                    Paragraph::new().add_run(
                        Run::new()
                            .add_text("Relationships")
                            .bold()
                            .size(22)
                            .color("312E81"),
                    ),
                );
                let mut rel_rows = vec![TableRow::new(vec![
                    TableCell::new().add_paragraph(
                        Paragraph::new().add_run(Run::new().add_text("Relation").bold().size(19)),
                    ),
                    TableCell::new().add_paragraph(
                        Paragraph::new().add_run(Run::new().add_text("Entry").bold().size(19)),
                    ),
                    TableCell::new().add_paragraph(
                        Paragraph::new().add_run(Run::new().add_text("Notes").bold().size(19)),
                    ),
                ])];
                for l in entry.outgoing_links.iter().chain(entry.incoming_links.iter()) {
                    rel_rows.push(TableRow::new(vec![
                        TableCell::new().add_paragraph(
                            Paragraph::new().add_run(Run::new().add_text(&l.label).size(19)),
                        ),
                        TableCell::new().add_paragraph(
                            Paragraph::new().add_run(
                                Run::new()
                                    .add_text(format!("{} ({})", l.other_title, l.other_category))
                                    .size(19),
                            ),
                        ),
                        TableCell::new().add_paragraph(
                            Paragraph::new().add_run(Run::new().add_text(&l.notes).size(19)),
                        ),
                    ]));
                }
                docx = docx.add_table(Table::new(rel_rows));
            }

            // Continuity Notes
            if !entry.continuity_notes.is_empty() {
                docx = docx.add_paragraph(
                    Paragraph::new().add_run(
                        Run::new()
                            .add_text("Age & Continuity")
                            .bold()
                            .size(22)
                            .color("B45309"),
                    ),
                );
                for note in &entry.continuity_notes {
                    let text = if let Some(w) = &note.warning {
                        format!(
                            "• {} (Year {}, {}): Age {} — WARNING: {}",
                            note.other_title, note.event_year, note.calendar_name, note.age, w
                        )
                    } else {
                        format!(
                            "• {} (Year {}, {}): Age {}",
                            note.other_title, note.event_year, note.calendar_name, note.age
                        )
                    };
                    docx = docx.add_paragraph(
                        Paragraph::new().add_run(Run::new().add_text(text).size(20)),
                    );
                }
            }

            // Embedded Images from assets/
            if include_images {
                for att in &entry.attachments {
                    if (att.media_type == "image" || att.media_type == "tiff")
                        && let Ok(png_bytes) = load_image_as_png_bytes(project_path, &att.path, 1000)
                    {
                        let (w_emu, h_emu) = compute_docx_emu_size(&png_bytes, 460);
                        let pic = Pic::new(&png_bytes).size(w_emu, h_emu);
                        docx = docx.add_paragraph(
                            Paragraph::new().add_run(Run::new().add_image(pic)),
                        );
                        let caption = if att.caption.is_empty() {
                            att.filename.clone()
                        } else {
                            format!("{} — {}", att.filename, att.caption)
                        };
                        docx = docx.add_paragraph(
                            Paragraph::new().add_run(
                                Run::new()
                                    .add_text(caption)
                                    .italic()
                                    .size(18)
                                    .color("6B7280"),
                            ),
                        );
                    }
                }
            }

            docx = docx.add_paragraph(Paragraph::new());
        }
    }

    let file = File::create(output_path)
        .map_err(|e| format!("Failed to create DOCX file: {}", e))?;
    docx.build()
        .pack(file)
        .map_err(|e| format!("Failed to write DOCX archive: {}", e))?;
    Ok(())
}

fn compute_docx_emu_size(png_bytes: &[u8], max_px_width: u32) -> (u32, u32) {
    if let Ok(img) = image::load_from_memory(png_bytes) {
        let w = img.width().max(1);
        let h = img.height().max(1);
        let scale = if w > max_px_width {
            max_px_width as f64 / w as f64
        } else {
            1.0
        };
        let target_w = ((w as f64 * scale) as u32).max(60);
        let target_h = ((h as f64 * scale) as u32).max(40);
        // 1 px at 96 DPI = 9525 EMU
        (target_w * 9525, target_h * 9525)
    } else {
        (400 * 9525, 300 * 9525)
    }
}

fn sanitize_sheet_name(name: &str, used: &mut HashSet<String>) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '\\' | '/' | '?' | '*' | '[' | ']' | ':' => ' ',
            _ => c,
        })
        .collect();
    let base: String = cleaned.trim().chars().take(28).collect();
    let base = if base.is_empty() {
        "Sheet".to_string()
    } else {
        base
    };
    let mut candidate = base.clone();
    let mut idx = 2;
    while used.contains(&candidate.to_lowercase()) {
        candidate = format!("{} {}", base, idx);
        idx += 1;
    }
    used.insert(candidate.to_lowercase());
    candidate
}

fn format_custom_fields_inline(fields: &[crate::models::CustomField]) -> String {
    fields
        .iter()
        .filter(|f| !f.value.trim().is_empty())
        .map(|f| format!("{}: {}", f.key, f.value))
        .collect::<Vec<_>>()
        .join(" | ")
}

fn write_excel_str(
    sheet: &mut Worksheet,
    row: u32,
    col: u16,
    text: &str,
    fmt: &Format,
) -> Result<(), XlsxError> {
    if text.chars().count() <= EXCEL_MAX_CELL_CHARS {
        sheet.write_string_with_format(row, col, text, fmt)?;
    } else {
        let mut truncated: String = text.chars().take(EXCEL_MAX_CELL_CHARS - 1).collect();
        truncated.push('…');
        sheet.write_string_with_format(row, col, &truncated, fmt)?;
    }
    Ok(())
}

fn export_xlsx(
    output_path: &Path,
    data: &PreparedExportData,
    excel_mode: &str,
) -> Result<(), String> {
    export_xlsx_inner(output_path, data, excel_mode)
        .map_err(|e| format!("Failed to generate XLSX workbook: {}", e))
}

fn export_xlsx_inner(
    output_path: &Path,
    data: &PreparedExportData,
    excel_mode: &str,
) -> Result<(), XlsxError> {
    let mut workbook = Workbook::new();

    let header_fmt = Format::new()
        .set_bold()
        .set_background_color(Color::RGB(0x312E81))
        .set_font_color(Color::White)
        .set_align(FormatAlign::VerticalCenter);
    let cell_fmt = Format::new()
        .set_text_wrap()
        .set_align(FormatAlign::Top);
    let bold_fmt = Format::new().set_bold().set_align(FormatAlign::Top);

    if excel_mode == "flat_table" {
        let sheet = workbook.add_worksheet();
        sheet.set_name("Story Bible Entries")?;

        let headers = [
            "ID",
            "Title",
            "Category",
            "Character Tier",
            "Calendar",
            "Year",
            "Display Date",
            "Time Elapsed",
            "Tags",
            "Summary",
            "Custom Fields",
            "Links",
            "Attachments",
            "Updated At",
        ];
        let widths = [
            18.0, 28.0, 16.0, 14.0, 20.0, 10.0, 22.0, 20.0, 22.0, 38.0, 42.0, 10.0, 12.0, 22.0,
        ];
        for (c, (h, w)) in headers.iter().zip(widths.iter()).enumerate() {
            sheet.write_string_with_format(0, c as u16, *h, &header_fmt)?;
            sheet.set_column_width(c as u16, *w)?;
        }

        for (i, e) in data.entries.iter().enumerate() {
            let r = (i + 1) as u32;
            write_excel_str(sheet, r, 0, &e.id, &cell_fmt)?;
            write_excel_str(sheet, r, 1, &e.title, &bold_fmt)?;
            write_excel_str(sheet, r, 2, &e.category_name, &cell_fmt)?;
            write_excel_str(sheet, r, 3, &e.character_tier, &cell_fmt)?;
            write_excel_str(sheet, r, 4, &e.calendar_name, &cell_fmt)?;
            if let Some(y) = e.event_year {
                sheet.write_number_with_format(r, 5, y as f64, &cell_fmt)?;
            }
            write_excel_str(sheet, r, 6, &e.formatted_date, &cell_fmt)?;
            write_excel_str(sheet, r, 7, &e.time_elapsed, &cell_fmt)?;
            write_excel_str(sheet, r, 8, &e.tags.join(", "), &cell_fmt)?;
            write_excel_str(sheet, r, 9, &e.summary, &cell_fmt)?;
            write_excel_str(
                sheet,
                r,
                10,
                &format_custom_fields_inline(&e.custom_fields),
                &cell_fmt,
            )?;
            sheet.write_number_with_format(
                r,
                11,
                (e.outgoing_links.len() + e.incoming_links.len()) as f64,
                &cell_fmt,
            )?;
            sheet.write_number_with_format(r, 12, e.attachments.len() as f64, &cell_fmt)?;
            write_excel_str(sheet, r, 13, &e.updated_at, &cell_fmt)?;
        }

        sheet.set_freeze_panes(1, 0)?;
        let last_row = data.entries.len().max(1) as u32;
        sheet.autofilter(0, 0, last_row, (headers.len() - 1) as u16)?;
    } else {
        // Multi-tab workbook
        let mut used_names = HashSet::new();

        // 1. Overview Sheet
        {
            let sheet = workbook.add_worksheet();
            let name = sanitize_sheet_name("Overview", &mut used_names);
            sheet.set_name(&name)?;
            sheet.set_column_width(0, 22.0)?;
            sheet.set_column_width(1, 56.0)?;

            sheet.write_string_with_format(0, 0, "Field", &header_fmt)?;
            sheet.write_string_with_format(0, 1, "Value", &header_fmt)?;
            let overview_rows = [
                ("Project Title", data.meta.title.clone()),
                ("Author", data.meta.author.clone()),
                ("Description", data.meta.description.clone()),
                ("Generated At", data.generated_at.clone()),
                ("Exported Entries", data.entries.len().to_string()),
                ("Relationships", data.links.len().to_string()),
                ("Calendars", data.calendars.len().to_string()),
            ];
            for (idx, (k, v)) in overview_rows.iter().enumerate() {
                let r = (idx + 1) as u32;
                write_excel_str(sheet, r, 0, k, &bold_fmt)?;
                write_excel_str(sheet, r, 1, v, &cell_fmt)?;
            }
        }

        // 2. Characters Sheet
        {
            let sheet = workbook.add_worksheet();
            let name = sanitize_sheet_name("Characters", &mut used_names);
            sheet.set_name(&name)?;
            let headers = [
                "Title",
                "Tier",
                "Calendar",
                "Birth Year",
                "Death Year",
                "Tags",
                "Summary",
                "Custom Fields",
                "Relationships",
            ];
            let widths = [26.0, 14.0, 20.0, 12.0, 12.0, 22.0, 38.0, 40.0, 36.0];
            for (c, (h, w)) in headers.iter().zip(widths.iter()).enumerate() {
                sheet.write_string_with_format(0, c as u16, *h, &header_fmt)?;
                sheet.set_column_width(c as u16, *w)?;
            }
            for (i, e) in data.characters.iter().enumerate() {
                let r = (i + 1) as u32;
                write_excel_str(sheet, r, 0, &e.title, &bold_fmt)?;
                write_excel_str(sheet, r, 1, &e.character_tier, &cell_fmt)?;
                write_excel_str(sheet, r, 2, &e.calendar_name, &cell_fmt)?;
                if let Some(b) = e.birth_year {
                    sheet.write_number_with_format(r, 3, b as f64, &cell_fmt)?;
                }
                if let Some(d) = e.death_year {
                    sheet.write_number_with_format(r, 4, d as f64, &cell_fmt)?;
                }
                write_excel_str(sheet, r, 5, &e.tags.join(", "), &cell_fmt)?;
                write_excel_str(sheet, r, 6, &e.summary, &cell_fmt)?;
                write_excel_str(
                    sheet,
                    r,
                    7,
                    &format_custom_fields_inline(&e.custom_fields),
                    &cell_fmt,
                )?;
                let rel_summary = e
                    .outgoing_links
                    .iter()
                    .map(|l| format!("{} -> {}", l.label, l.other_title))
                    .chain(
                        e.incoming_links
                            .iter()
                            .map(|l| format!("{} <- {}", l.label, l.other_title)),
                    )
                    .collect::<Vec<_>>()
                    .join("; ");
                write_excel_str(sheet, r, 8, &rel_summary, &cell_fmt)?;
            }
            sheet.set_freeze_panes(1, 0)?;
            sheet.autofilter(
                0,
                0,
                data.characters.len().max(1) as u32,
                (headers.len() - 1) as u16,
            )?;
        }

        // 3. Timeline Sheet
        {
            let sheet = workbook.add_worksheet();
            let name = sanitize_sheet_name("Timeline", &mut used_names);
            sheet.set_name(&name)?;
            let headers = [
                "Event",
                "Calendar",
                "Year",
                "Display Date",
                "Time Elapsed",
                "Characters & Ages",
                "Continuity Warnings",
                "Summary",
                "Custom Fields",
            ];
            let widths = [28.0, 20.0, 10.0, 22.0, 20.0, 32.0, 36.0, 38.0, 36.0];
            for (c, (h, w)) in headers.iter().zip(widths.iter()).enumerate() {
                sheet.write_string_with_format(0, c as u16, *h, &header_fmt)?;
                sheet.set_column_width(c as u16, *w)?;
            }
            for (i, ev) in data.events_chronological.iter().enumerate() {
                let r = (i + 1) as u32;
                write_excel_str(sheet, r, 0, &ev.title, &bold_fmt)?;
                write_excel_str(sheet, r, 1, &ev.calendar_name, &cell_fmt)?;
                if let Some(y) = ev.event_year {
                    sheet.write_number_with_format(r, 2, y as f64, &cell_fmt)?;
                }
                write_excel_str(sheet, r, 3, &ev.formatted_date, &cell_fmt)?;
                write_excel_str(sheet, r, 4, &ev.time_elapsed, &cell_fmt)?;
                let ages = ev
                    .continuity_notes
                    .iter()
                    .map(|n| format!("{} (Age {})", n.other_title, n.age))
                    .collect::<Vec<_>>()
                    .join("; ");
                let warnings = ev
                    .continuity_notes
                    .iter()
                    .filter_map(|n| n.warning.clone())
                    .collect::<Vec<_>>()
                    .join("; ");
                write_excel_str(sheet, r, 5, &ages, &cell_fmt)?;
                write_excel_str(sheet, r, 6, &warnings, &cell_fmt)?;
                write_excel_str(sheet, r, 7, &ev.summary, &cell_fmt)?;
                write_excel_str(
                    sheet,
                    r,
                    8,
                    &format_custom_fields_inline(&ev.custom_fields),
                    &cell_fmt,
                )?;
            }
            sheet.set_freeze_panes(1, 0)?;
            sheet.autofilter(
                0,
                0,
                data.events_chronological.len().max(1) as u32,
                (headers.len() - 1) as u16,
            )?;
        }

        // 4. Category sheets for Places, Factions, Items, Lore, Plot Arcs, Custom Categories
        for group in &data.categories_grouped {
            if group.id == "characters" || group.id == "events" {
                continue;
            }
            let sheet = workbook.add_worksheet();
            let name = sanitize_sheet_name(&group.name, &mut used_names);
            sheet.set_name(&name)?;
            let headers = ["Title", "Tags", "Summary", "Custom Fields", "Notes", "Updated At"];
            let widths = [28.0, 22.0, 38.0, 42.0, 48.0, 22.0];
            for (c, (h, w)) in headers.iter().zip(widths.iter()).enumerate() {
                sheet.write_string_with_format(0, c as u16, *h, &header_fmt)?;
                sheet.set_column_width(c as u16, *w)?;
            }
            for (i, e) in group.entries.iter().enumerate() {
                let r = (i + 1) as u32;
                write_excel_str(sheet, r, 0, &e.title, &bold_fmt)?;
                write_excel_str(sheet, r, 1, &e.tags.join(", "), &cell_fmt)?;
                write_excel_str(sheet, r, 2, &e.summary, &cell_fmt)?;
                write_excel_str(
                    sheet,
                    r,
                    3,
                    &format_custom_fields_inline(&e.custom_fields),
                    &cell_fmt,
                )?;
                write_excel_str(sheet, r, 4, &e.body, &cell_fmt)?;
                write_excel_str(sheet, r, 5, &e.updated_at, &cell_fmt)?;
            }
            sheet.set_freeze_panes(1, 0)?;
            sheet.autofilter(
                0,
                0,
                group.entries.len().max(1) as u32,
                (headers.len() - 1) as u16,
            )?;
        }

        // 5. Relationships Sheet
        {
            let sheet = workbook.add_worksheet();
            let name = sanitize_sheet_name("Relationships", &mut used_names);
            sheet.set_name(&name)?;
            let headers = [
                "Source Entry",
                "Source Category",
                "Forward Label",
                "Target Entry",
                "Target Category",
                "Reverse Label",
                "Notes",
            ];
            let widths = [26.0, 16.0, 20.0, 26.0, 16.0, 20.0, 36.0];
            for (c, (h, w)) in headers.iter().zip(widths.iter()).enumerate() {
                sheet.write_string_with_format(0, c as u16, *h, &header_fmt)?;
                sheet.set_column_width(c as u16, *w)?;
            }
            for (i, l) in data.links.iter().enumerate() {
                let r = (i + 1) as u32;
                write_excel_str(sheet, r, 0, &l.source_title, &bold_fmt)?;
                write_excel_str(sheet, r, 1, &l.source_category, &cell_fmt)?;
                write_excel_str(sheet, r, 2, &l.forward_label, &cell_fmt)?;
                write_excel_str(sheet, r, 3, &l.target_title, &bold_fmt)?;
                write_excel_str(sheet, r, 4, &l.target_category, &cell_fmt)?;
                write_excel_str(sheet, r, 5, &l.reverse_label, &cell_fmt)?;
                write_excel_str(sheet, r, 6, &l.notes, &cell_fmt)?;
            }
            sheet.set_freeze_panes(1, 0)?;
            sheet.autofilter(
                0,
                0,
                data.links.len().max(1) as u32,
                (headers.len() - 1) as u16,
            )?;
        }
    }

    workbook.save(output_path)?;
    Ok(())
}

/// Pure-Rust self-contained PDF 1.4 writer using standard Type1 Helvetica fonts (WinAnsiEncoding).
fn export_pure_rust_pdf(output_path: &Path, title: &str, markdown: &str) -> Result<(), String> {
    #[derive(Clone)]
    struct PdfLine {
        font: &'static str, // "F1" regular, "F2" bold, "F3" italic
        size: f32,
        x: f32,
        text: String,
        space_before: f32,
        space_after: f32,
        rule_below: bool,
    }

    let mut lines: Vec<PdfLine> = Vec::new();
    let margin_left: f32 = 54.0;
    let page_width: f32 = 612.0; // US Letter
    let page_height: f32 = 792.0;
    let usable_width = page_width - margin_left * 2.0;

    for raw_line in markdown.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            lines.push(PdfLine {
                font: "F1",
                size: 10.0,
                x: margin_left,
                text: String::new(),
                space_before: 0.0,
                space_after: 5.0,
                rule_below: false,
            });
            continue;
        }
        if trimmed == "---" || trimmed == "***" {
            lines.push(PdfLine {
                font: "F1",
                size: 6.0,
                x: margin_left,
                text: String::new(),
                space_before: 4.0,
                space_after: 8.0,
                rule_below: true,
            });
            continue;
        }

        let (font, size, x, text, sb, sa, rule) = if let Some(h) = trimmed.strip_prefix("# ") {
            ("F2", 18.0, margin_left, strip_md_inline(h), 10.0, 6.0, true)
        } else if let Some(h) = trimmed.strip_prefix("## ") {
            ("F2", 14.0, margin_left, strip_md_inline(h), 10.0, 4.0, true)
        } else if let Some(h) = trimmed.strip_prefix("### ") {
            ("F2", 12.0, margin_left, strip_md_inline(h), 8.0, 3.0, false)
        } else if let Some(h) = trimmed.strip_prefix("#### ") {
            ("F2", 11.0, margin_left, strip_md_inline(h), 6.0, 2.0, false)
        } else if let Some(q) = trimmed.strip_prefix("> ") {
            ("F3", 10.0, margin_left + 14.0, strip_md_inline(q), 2.0, 3.0, false)
        } else if let Some(b) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("* "))
        {
            (
                "F1",
                10.0,
                margin_left + 10.0,
                format!("- {}", strip_md_inline(b)),
                1.0,
                2.0,
                false,
            )
        } else {
            ("F1", 10.0, margin_left, strip_md_inline(trimmed), 1.0, 3.0, false)
        };

        let max_chars = ((usable_width - (x - margin_left)) / (size * 0.52)).max(24.0) as usize;
        let wrapped = wrap_text(&text, max_chars);
        let len = wrapped.len();
        for (idx, chunk) in wrapped.into_iter().enumerate() {
            lines.push(PdfLine {
                font,
                size,
                x,
                text: chunk,
                space_before: if idx == 0 { sb } else { 0.0 },
                space_after: if idx + 1 == len { sa } else { 2.0 },
                rule_below: rule && idx + 1 == len,
            });
        }
    }

    // Paginate
    let mut pages: Vec<String> = Vec::new();
    let mut current_ops = String::new();
    let mut y = page_height - 54.0;
    let bottom_margin = 56.0;

    for line in &lines {
        let needed =
            line.space_before + line.size + line.space_after + if line.rule_below { 4.0 } else { 0.0 };
        if y - needed < bottom_margin {
            pages.push(current_ops);
            current_ops = String::new();
            y = page_height - 54.0;
        }
        y -= line.space_before + line.size;
        if !line.text.is_empty() {
            current_ops.push_str(&format!(
                "BT /{} {:.1} Tf {:.1} {:.1} Td ({}) Tj ET\n",
                line.font,
                line.size,
                line.x,
                y,
                escape_pdf_string(&line.text)
            ));
        }
        if line.rule_below {
            let ry = y - 4.0;
            current_ops.push_str(&format!(
                "0.75 0.77 0.85 RG 0.6 w {:.1} {:.1} m {:.1} {:.1} l S 0 0 0 RG\n",
                margin_left,
                ry,
                page_width - margin_left,
                ry
            ));
            y -= 4.0;
        }
        y -= line.space_after;
    }
    if !current_ops.is_empty() || pages.is_empty() {
        pages.push(current_ops);
    }

    // Add footers with page numbers
    let total_pages = pages.len();
    for (idx, ops) in pages.iter_mut().enumerate() {
        let footer = format!("{}  |  Page {} of {}", title, idx + 1, total_pages);
        ops.push_str(&format!(
            "BT /F1 8.5 Tf 0.45 0.45 0.50 rg {:.1} 30.0 Td ({}) Tj 0 0 0 rg ET\n",
            margin_left,
            escape_pdf_string(&footer)
        ));
    }

    // Assemble PDF objects
    let mut objects: Vec<String> = Vec::new();
    objects.push("<< /Type /Catalog /Pages 2 0 R >>".to_string());

    let kids: Vec<String> = (0..total_pages)
        .map(|i| format!("{} 0 R", 7 + i * 2))
        .collect();
    objects.push(format!(
        "<< /Type /Pages /Kids [{}] /Count {} >>",
        kids.join(" "),
        total_pages
    ));
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>".to_string());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>".to_string());
    objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>".to_string());

    for (i, stream) in pages.iter().enumerate() {
        let content_id = 6 + i * 2;
        objects.push(format!(
            "<< /Length {} >>\nstream\n{}endstream",
            stream.len(),
            stream
        ));
        objects.push(format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents {} 0 R >>",
            content_id
        ));
    }

    let mut pdf = Vec::<u8>::new();
    pdf.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    let mut offsets: Vec<usize> = Vec::with_capacity(objects.len() + 1);
    offsets.push(0);

    for (idx, body) in objects.iter().enumerate() {
        offsets.push(pdf.len());
        let obj_str = format!("{} 0 obj\n{}\nendobj\n", idx + 1, body);
        pdf.extend_from_slice(obj_str.as_bytes());
    }

    let xref_offset = pdf.len();
    pdf.extend_from_slice(format!("xref\n0 {}\n", objects.len() + 1).as_bytes());
    pdf.extend_from_slice(b"0000000000 65535 f \n");
    for off in offsets.iter().skip(1) {
        pdf.extend_from_slice(format!("{:010} 00000 n \n", off).as_bytes());
    }
    pdf.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            objects.len() + 1,
            xref_offset
        )
        .as_bytes(),
    );

    std::fs::write(output_path, &pdf).map_err(|e| format!("Failed to write PDF file: {}", e))?;
    Ok(())
}

fn strip_md_inline(input: &str) -> String {
    input
        .replace("**", "")
        .replace("__", "")
        .replace('`', "")
        .replace("→", "->")
        .replace("←", "<-")
        .replace('–', "-")
        .replace('—', "--")
        .replace('•', "-")
        .replace('…', "...")
        .replace(['‘', '’'], "'")
        .replace(['“', '”'], "\"")
        .replace('⏱', "[Time]")
        .replace('⚠', "[WARNING]")
}

/// Encode string into PDF literal string supporting full WinAnsiEncoding (ASCII + Latin-1 0xA0..=0xFF).
fn escape_pdf_string(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let code = ch as u32;
        if code <= 0x7F {
            match ch {
                '\\' => out.push_str("\\\\"),
                '(' => out.push_str("\\("),
                ')' => out.push_str("\\)"),
                c if c.is_control() => out.push(' '),
                c => out.push(c),
            }
        } else if (0xA0..=0xFF).contains(&code) {
            out.push_str(&format!("\\{:03o}", code));
        } else {
            out.push('?');
        }
    }
    out
}

fn wrap_text(text: &str, max_chars: usize) -> Vec<String> {
    let max_chars = max_chars.max(8);
    if text.chars().count() <= max_chars {
        return vec![text.to_string()];
    }
    let mut out = Vec::new();
    let mut current = String::new();
    let mut current_len = 0usize;

    for word in text.split_whitespace() {
        let word_len = word.chars().count();
        if word_len > max_chars {
            if !current.is_empty() {
                out.push(current);
                current = String::new();
                current_len = 0;
            }
            let chars: Vec<char> = word.chars().collect();
            for chunk in chars.chunks(max_chars) {
                let s: String = chunk.iter().collect();
                if chunk.len() == max_chars {
                    out.push(s);
                } else {
                    current = s;
                    current_len = chunk.len();
                }
            }
            continue;
        }

        if current.is_empty() {
            current.push_str(word);
            current_len = word_len;
        } else if current_len + 1 + word_len <= max_chars {
            current.push(' ');
            current.push_str(word);
            current_len += 1 + word_len;
        } else {
            out.push(current);
            current = word.to_string();
            current_len = word_len;
        }
    }
    if !current.is_empty() {
        out.push(current);
    }
    if out.is_empty() {
        out.push(String::new());
    }
    out
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn is_markdown_table_separator(line: &str) -> bool {
    let trimmed = line.trim();
    if !(trimmed.starts_with('|') && trimmed.ends_with('|')) {
        return false;
    }
    let inner = &trimmed[1..trimmed.len() - 1];
    !inner.is_empty()
        && inner.contains('-')
        && inner
            .chars()
            .all(|c| matches!(c, '|' | '-' | ':' | ' ' | '\t'))
}

fn simple_markdown_to_html(md: &str) -> String {
    let mut out = String::new();
    let mut in_ul = false;
    let mut in_table = false;

    let close_ul = |out: &mut String, in_ul: &mut bool| {
        if *in_ul {
            out.push_str("</ul>\n");
            *in_ul = false;
        }
    };
    let close_table = |out: &mut String, in_table: &mut bool| {
        if *in_table {
            out.push_str("</tbody></table>\n");
            *in_table = false;
        }
    };

    for line in md.lines() {
        let t = line.trim();
        if t.is_empty() {
            close_ul(&mut out, &mut in_ul);
            close_table(&mut out, &mut in_table);
            continue;
        }
        if t == "---" || t == "***" {
            close_ul(&mut out, &mut in_ul);
            close_table(&mut out, &mut in_table);
            out.push_str("<hr />\n");
            continue;
        }
        if t.starts_with('|') && t.ends_with('|') {
            close_ul(&mut out, &mut in_ul);
            if is_markdown_table_separator(t) {
                continue;
            }
            let cells: Vec<&str> = t.trim_matches('|').split('|').map(|c| c.trim()).collect();
            if !in_table {
                out.push_str("<table><thead><tr>");
                for c in &cells {
                    out.push_str(&format!("<th>{}</th>", format_inline_html(c)));
                }
                out.push_str("</tr></thead><tbody>\n");
                in_table = true;
            } else {
                out.push_str("<tr>");
                for c in &cells {
                    out.push_str(&format!("<td>{}</td>", format_inline_html(c)));
                }
                out.push_str("</tr>\n");
            }
            continue;
        } else {
            close_table(&mut out, &mut in_table);
        }

        if let Some(h) = t.strip_prefix("#### ") {
            close_ul(&mut out, &mut in_ul);
            out.push_str(&format!("<h4>{}</h4>\n", format_inline_html(h)));
        } else if let Some(h) = t.strip_prefix("### ") {
            close_ul(&mut out, &mut in_ul);
            out.push_str(&format!("<h3>{}</h3>\n", format_inline_html(h)));
        } else if let Some(h) = t.strip_prefix("## ") {
            close_ul(&mut out, &mut in_ul);
            out.push_str(&format!("<h2>{}</h2>\n", format_inline_html(h)));
        } else if let Some(h) = t.strip_prefix("# ") {
            close_ul(&mut out, &mut in_ul);
            out.push_str(&format!("<h1>{}</h1>\n", format_inline_html(h)));
        } else if let Some(q) = t.strip_prefix("> ") {
            close_ul(&mut out, &mut in_ul);
            out.push_str(&format!("<blockquote>{}</blockquote>\n", format_inline_html(q)));
        } else if let Some(item) = t.strip_prefix("- ").or_else(|| t.strip_prefix("* ")) {
            if !in_ul {
                out.push_str("<ul>\n");
                in_ul = true;
            }
            out.push_str(&format!("<li>{}</li>\n", format_inline_html(item)));
        } else {
            close_ul(&mut out, &mut in_ul);
            out.push_str(&format!("<p>{}</p>\n", format_inline_html(t)));
        }
    }
    close_ul(&mut out, &mut in_ul);
    close_table(&mut out, &mut in_table);
    out
}

fn format_delimited(input: &str, delim: &str, open_tag: &str, close_tag: &str) -> String {
    let parts: Vec<&str> = input.split(delim).collect();
    if parts.len() < 3 {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len() + 16);
    let mut open = false;
    for (idx, part) in parts.iter().enumerate() {
        if idx > 0 {
            if open {
                out.push_str(close_tag);
            } else {
                out.push_str(open_tag);
            }
            open = !open;
        }
        out.push_str(part);
    }
    if open {
        out.push_str(close_tag);
    }
    out
}

/// Renders escaped inline `code`, **bold**, and *italic* without corrupting code spans.
fn format_inline_html(s: &str) -> String {
    let escaped = escape_html(s);
    let mut out = String::with_capacity(escaped.len() + 16);
    let code_parts: Vec<&str> = escaped.split('`').collect();
    let has_paired_code = code_parts.len() >= 3;

    if !has_paired_code {
        let bolded = format_delimited(&escaped, "**", "<strong>", "</strong>");
        return format_delimited(&bolded, "*", "<em>", "</em>");
    }

    for (idx, seg) in code_parts.iter().enumerate() {
        if idx % 2 == 1 && idx + 1 < code_parts.len() {
            out.push_str("<code>");
            out.push_str(seg);
            out.push_str("</code>");
        } else {
            let bolded = format_delimited(seg, "**", "<strong>", "</strong>");
            out.push_str(&format_delimited(&bolded, "*", "<em>", "</em>"));
        }
    }
    out
}
