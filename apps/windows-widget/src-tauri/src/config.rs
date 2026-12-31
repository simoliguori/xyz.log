use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Persistent widget config. `tabs` is opaque (the tile layout lives in the
/// TypeScript frontend): we store it as-is.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default)]
    pub folder: String,
    /// no vault: the data is in the app's own folder
    #[serde(default)]
    pub local: bool,
    #[serde(default = "default_lang")]
    pub lang: String,
    #[serde(default = "default_date_format")]
    pub date_format: String,
    #[serde(default = "default_accent")]
    pub accent: String,
    #[serde(default = "default_opacity")]
    pub opacity: u32,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default = "default_true")]
    pub autostart: bool,
    #[serde(default = "default_true")]
    pub notifications: bool,
    /// sync the accent with Obsidian's color (read from appearance.json)
    #[serde(default = "default_true")]
    pub sync_accent: bool,
    /// where the accent comes from: "neutral" | "obsidian" | "windows" | "custom"
    #[serde(default = "default_accent_source")]
    pub accent_source: String,
    /// the config already went through the switch to a neutral default (frontend's)
    #[serde(default)]
    pub neutral_seen: bool,
    /// id of the sound played when a reminder fires ("none" to stay silent)
    #[serde(default = "default_notif_sound")]
    pub notif_sound: String,
    /// Task ordering ("date" | "added-desc" | ... )
    #[serde(default = "default_todo_sort")]
    pub todo_sort: String,
    /// pin overdue tasks to the top, statically, in every sort mode
    #[serde(default)]
    pub overdue_top: bool,
    /// or after today's and the coming ones
    #[serde(default = "default_true")]
    pub overdue_last: bool,
    /// among the overdue tasks, the ones missed last come first
    #[serde(default = "default_true")]
    pub overdue_newest: bool,
    /// room above and below each row, in px
    #[serde(default = "default_gap")]
    pub task_gap: u32,
    #[serde(default = "default_gap")]
    pub habit_gap: u32,
    /// stay on one view, without the bar at the top
    #[serde(default)]
    pub lock_view: bool,
    /// the logo animation at every start, not only at the first setup
    #[serde(default)]
    pub boot_anim: bool,
    /// task groups closed by the user
    #[serde(default)]
    pub collapsed: Vec<String>,
    /// custom end-of-day time "HH:mm" (habit day rolls over here; "00:00" = midnight)
    #[serde(default = "default_day_end")]
    pub day_end: String,
    /// index of the tab left open
    #[serde(default)]
    pub active_tab: u32,
    #[serde(default)]
    pub tabs: serde_json::Value,
    /// the bad-habits strip docked under the main window
    #[serde(default)]
    pub bad_strip: BadStripConfig,
}

/// The docked bad-habits strip window (shown/hidden + its height).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BadStripConfig {
    /// Off by default — the bad-habits strip is opt-in, toggled from the top bar.
    #[serde(default)]
    pub show: bool,
    #[serde(default = "default_strip_height")]
    pub height: u32,
    /// dock width as a fraction of the Overview row, and the side it is anchored to
    #[serde(default = "default_strip_width")]
    pub width: f64,
    #[serde(default = "default_strip_side")]
    pub side: String,
}

fn default_strip_width() -> f64 {
    0.5
}
fn default_strip_side() -> String {
    "right".into()
}
fn default_strip_height() -> u32 {
    96
}

impl Default for BadStripConfig {
    fn default() -> Self {
        BadStripConfig {
            show: false,
            height: default_strip_height(),
            width: default_strip_width(),
            side: default_strip_side(),
        }
    }
}

fn default_lang() -> String {
    "en".into()
}
fn default_date_format() -> String {
    "dmy".into()
}
fn default_accent_source() -> String {
    "neutral".into()
}
fn default_notif_sound() -> String {
    "chime".into()
}
fn default_todo_sort() -> String {
    "date".into()
}
fn default_day_end() -> String {
    "00:00".into()
}
fn default_accent() -> String {
    "#44437a".into()
}
fn default_opacity() -> u32 {
    95
}
fn default_gap() -> u32 {
    3
}
fn default_true() -> bool {
    true
}

impl Default for AppConfig {
    fn default() -> Self {
        AppConfig {
            folder: String::new(),
            local: false,
            lang: "en".into(),
            date_format: default_date_format(),
            accent: default_accent(),
            opacity: default_opacity(),
            task_gap: default_gap(),
            habit_gap: default_gap(),
            pinned: false,
            autostart: true,
            notifications: true,
            sync_accent: true,
            accent_source: default_accent_source(),
            neutral_seen: false,
            notif_sound: default_notif_sound(),
            todo_sort: default_todo_sort(),
            overdue_top: false,
            overdue_last: true,
            overdue_newest: true,
            lock_view: false,
            boot_anim: false,
            collapsed: Vec::new(),
            day_end: default_day_end(),
            active_tab: 0,
            tabs: serde_json::Value::Null,
            bad_strip: BadStripConfig::default(),
        }
    }
}

pub fn config_path(dir: &PathBuf) -> PathBuf {
    dir.join("config.json")
}

pub fn load(dir: &PathBuf) -> AppConfig {
    let path = config_path(dir);
    std::fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<AppConfig>(&s).ok())
        .unwrap_or_default()
}

pub fn save(dir: &PathBuf, cfg: &AppConfig) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let path = config_path(dir);
    let json = serde_json::to_string_pretty(cfg).unwrap_or_else(|_| "{}".into());
    std::fs::write(path, json)
}
