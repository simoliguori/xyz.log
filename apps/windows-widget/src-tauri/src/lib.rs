use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_notification::NotificationExt;

mod config;
mod gadget;
mod notify;
mod vault;

use config::AppConfig;
use notify::Reminder;
use vault::VaultFiles;

#[derive(Default)]
struct AppState {
    config: Mutex<AppConfig>,
    reminders: Mutex<Vec<Reminder>>,
    fired: Mutex<HashSet<String>>,
}

/* ------------------------- commands ------------------------- */

#[tauri::command]
fn get_config(state: State<AppState>) -> AppConfig {
    state.config.lock().unwrap().clone()
}

#[tauri::command]
fn set_config(app: AppHandle, state: State<AppState>, cfg: AppConfig) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    config::save(&dir, &cfg).map_err(|e| e.to_string())?;
    *state.config.lock().unwrap() = cfg;
    Ok(())
}

#[tauri::command]
fn read_files(state: State<AppState>) -> VaultFiles {
    let folder = state.config.lock().unwrap().folder.clone();
    vault::read_files(&folder)
}

#[tauri::command]
fn write_file(state: State<AppState>, which: String, content: String) -> Result<(), String> {
    let folder = state.config.lock().unwrap().folder.clone();
    vault::write_file(&folder, &which, &content).map_err(|e| e.to_string())
}

#[tauri::command]
fn attach_media(state: State<AppState>, name: String, data: Vec<u8>) -> Result<String, String> {
    let folder = state.config.lock().unwrap().folder.clone();
    vault::attach_media(&folder, &name, &data).map_err(|e| e.to_string())
}

#[tauri::command]
fn media_data_url(state: State<AppState>, rel: String) -> Result<String, String> {
    let folder = state.config.lock().unwrap().folder.clone();
    vault::media_data_url(&folder, &rel).map_err(|e| e.to_string())
}

#[tauri::command]
fn pick_folder(app: AppHandle) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    // non-blocking dialog: the command runs off the UI thread, so waiting for
    // the choice here doesn't freeze the window (blocking_* would).
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog().file().pick_folder(move |path| {
        let _ = tx.send(path);
    });
    rx.recv().ok().flatten().map(|p| p.to_string())
}

#[tauri::command]
fn locate_data_folder(vault: String) -> Option<String> {
    vault::locate_data_folder(&vault)
}

#[tauri::command]
fn create_data_folder(parent: String) -> Result<String, String> {
    vault::create_data_folder(&parent).map_err(|e| e.to_string())
}

#[tauri::command]
fn windows_accent() -> Option<String> {
    #[cfg(windows)]
    {
        use windows::UI::ViewManagement::{UIColorType, UISettings};
        let settings = UISettings::new().ok()?;
        let c = settings.GetColorValue(UIColorType::Accent).ok()?;
        return Some(format!("#{:02X}{:02X}{:02X}", c.R, c.G, c.B));
    }
    #[allow(unreachable_code)]
    None
}

#[tauri::command]
fn obsidian_accent(state: State<AppState>) -> Option<String> {
    let folder = state.config.lock().unwrap().folder.clone();
    vault::obsidian_accent(&folder)
}

#[tauri::command]
fn open_note(state: State<AppState>, note: String) -> Result<(), String> {
    let folder = state.config.lock().unwrap().folder.clone();
    vault::open_note(&folder, &note).map_err(|e| e.to_string())
}

#[tauri::command]
fn minimize_window(window: WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn close_window(window: WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
fn sync_reminders(state: State<AppState>, reminders: Vec<Reminder>) {
    *state.reminders.lock().unwrap() = reminders;
}

#[tauri::command]
fn notify_now(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_opacity(window: WebviewWindow, pct: u32) {
    gadget::set_opacity(&window, pct);
}

#[tauri::command]
fn set_pinned(window: WebviewWindow, on: bool) {
    gadget::set_pinned(&window, on);
}

/// Show or hide the docked bad-habits strip window from the main UI. Mirrors the
/// tray "Bad habits strip" toggle (the tray check re-syncs on next launch).
#[tauri::command]
fn set_bad_strip(app: AppHandle, state: State<AppState>, on: bool) -> Result<(), String> {
    let (height, has_folder) = {
        let mut cfg = state.config.lock().unwrap();
        cfg.bad_strip.show = on;
        (cfg.bad_strip.height, !cfg.folder.trim().is_empty())
    };
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let cfg = state.config.lock().unwrap().clone();
    config::save(&dir, &cfg).map_err(|e| e.to_string())?;
    if let (Some(main), Some(strip)) =
        (app.get_webview_window("main"), app.get_webview_window("strip"))
    {
        // never show the strip before a vault is linked (onboarding)
        if on && has_folder {
            reposition_strip(&main, &strip, height);
            let _ = strip.show();
        } else {
            let _ = strip.hide();
        }
    }
    Ok(())
}

#[tauri::command]
fn set_autostart(app: AppHandle, on: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    let m = app.autolaunch();
    if on {
        m.enable().map_err(|e| e.to_string())
    } else {
        m.disable().map_err(|e| e.to_string())
    }
}

/* ------------------------- support ------------------------- */

/// Dock the bad-habits strip flush under the main window: same x and width,
/// just below it, at the configured height. Called on launch and whenever the
/// main window moves or resizes. All in physical pixels so DPI stays correct.
fn reposition_strip(main: &WebviewWindow, strip: &WebviewWindow, height: u32) {
    if let (Ok(pos), Ok(size), Ok(scale)) =
        (main.outer_position(), main.outer_size(), main.scale_factor())
    {
        let h = (height as f64 * scale).round() as u32;
        let _ = strip.set_position(PhysicalPosition::new(pos.x, pos.y + size.height as i32));
        let _ = strip.set_size(PhysicalSize::new(size.width, h));
    }
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let strip_on = app.state::<AppState>().config.lock().unwrap().bad_strip.show;
    let show = MenuItem::with_id(app, "show", "Show / Hide", true, None::<&str>)?;
    let strip_item =
        CheckMenuItem::with_id(app, "strip", "Bad habits strip", true, strip_on, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &strip_item, &quit])?;
    let strip_item = strip_item.clone();
    let _tray = TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .tooltip("xyz.log")
        .menu(&menu)
        .on_menu_event(move |app, event| match event.id.as_ref() {
            "show" => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = if w.is_visible().unwrap_or(false) {
                        w.hide()
                    } else {
                        let _ = w.show();
                        w.set_focus()
                    };
                }
            }
            "strip" => {
                let state = app.state::<AppState>();
                let (on, height) = {
                    let mut cfg = state.config.lock().unwrap();
                    cfg.bad_strip.show = !cfg.bad_strip.show;
                    (cfg.bad_strip.show, cfg.bad_strip.height)
                };
                if let Ok(dir) = app.path().app_config_dir() {
                    let cfg = state.config.lock().unwrap().clone();
                    let _ = config::save(&dir, &cfg);
                }
                let _ = strip_item.set_checked(on);
                if let (Some(main), Some(strip)) =
                    (app.get_webview_window("main"), app.get_webview_window("strip"))
                {
                    if on {
                        reposition_strip(&main, &strip, height);
                        let _ = strip.show();
                    } else {
                        let _ = strip.hide();
                    }
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

fn start_scheduler(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(20));
        let state = app.state::<AppState>();
        if !state.config.lock().unwrap().notifications {
            continue;
        }
        let reminders = state.reminders.lock().unwrap().clone();
        let due = {
            let mut fired = state.fired.lock().unwrap();
            notify::due_now(chrono::Local::now(), &reminders, &mut fired)
        };
        let fired = !due.is_empty();
        for (title, body) in due {
            let _ = app.notification().builder().title(title).body(body).show();
        }
        // let the frontend play the chosen custom sound
        if fired {
            let _ = app.emit("reminder-fired", ());
        }
    });
}

fn start_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last: u128 = 0;
        loop {
            std::thread::sleep(Duration::from_secs(2));
            let folder = app.state::<AppState>().config.lock().unwrap().folder.clone();
            if folder.trim().is_empty() {
                continue;
            }
            let sig = vault::signature(&folder);
            if last == 0 {
                last = sig;
                continue;
            }
            if sig != last {
                last = sig;
                let _ = app.emit("vault-changed", ());
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // remember the window position and size between launches (the strip is
        // docked under main programmatically, so it's excluded from restore)
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["strip"])
                .build(),
        )
        // self-update from GitHub releases, and relaunch after installing
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_config,
            set_config,
            read_files,
            write_file,
            attach_media,
            media_data_url,
            pick_folder,
            sync_reminders,
            notify_now,
            set_opacity,
            set_pinned,
            set_bad_strip,
            set_autostart,
            obsidian_accent,
            windows_accent,
            open_note,
            locate_data_folder,
            create_data_folder,
            minimize_window,
            close_window
        ])
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            let cfg = config::load(&dir);

            let main = app.get_webview_window("main");
            if let Some(window) = &main {
                gadget::set_opacity(window, cfg.opacity);
                if cfg.pinned {
                    gadget::set_pinned(window, true);
                } else {
                    let _ = window.set_always_on_bottom(false);
                }
            }

            // Bad-habits strip: a second window docked flush under the main one,
            // mirroring its gadget state, repositioned whenever main moves/resizes.
            if let (Some(main), Some(strip)) = (&main, app.get_webview_window("strip")) {
                gadget::set_opacity(&strip, cfg.opacity);
                if cfg.pinned {
                    gadget::set_pinned(&strip, true);
                }
                reposition_strip(main, &strip, cfg.bad_strip.height);
                // only dock the strip once a vault is linked — never over onboarding
                if cfg.bad_strip.show && !cfg.folder.trim().is_empty() {
                    let _ = strip.show();
                }
                let height = cfg.bad_strip.height;
                let strip_handle = strip.clone();
                main.on_window_event(move |event| {
                    if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                        if let Some(main) = strip_handle.app_handle().get_webview_window("main") {
                            reposition_strip(&main, &strip_handle, height);
                        }
                    }
                });
            }

            {
                use tauri_plugin_autostart::ManagerExt;
                let m = app.autolaunch();
                let _ = if cfg.autostart { m.enable() } else { m.disable() };
            }

            *app.state::<AppState>().config.lock().unwrap() = cfg;

            build_tray(app)?;
            start_scheduler(app.handle().clone());
            start_watcher(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start the xyz.log widget");
}
