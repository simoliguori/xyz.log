use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_window_state::StateFlags;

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
fn create_data_folder_in_vault(vault: String) -> Result<String, String> {
    vault::create_data_folder_in_vault(&vault).map_err(|e| e.to_string())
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
fn open_url(url: String) -> Result<(), String> {
    // only follow http(s) links, never arbitrary schemes handed to the shell
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return Err("unsupported url".into());
    }
    vault::open_url(&url).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_onboard_window(window: WebviewWindow, state: State<AppState>, on: bool, width: f64, height: f64) {
    // First-run onboarding gets a fixed size measured to the content (no scroll, no
    // dead space); once a vault is linked we restore the normal resizable widget.
    if on {
        let w = if width > 100.0 { width } else { 400.0 };
        let h = if height > 100.0 { height } else { 560.0 };
        let _ = window.set_resizable(false);
        let _ = window.set_size(tauri::LogicalSize::new(w, h));
        let _ = window.center();
    } else {
        let _ = window.set_resizable(true);
        let _ = window.set_size(tauri::LogicalSize::new(900.0, 560.0));
        let _ = window.center();
    }
    // changing the window frame (resizable/size) drops the Win32 layered-window
    // alpha, so re-apply the saved opacity to keep the glass translucency
    let pct = state.config.lock().unwrap().opacity;
    gadget::set_opacity(&window, pct);
}

#[tauri::command]
fn minimize_window(app: AppHandle) {
    // No taskbar button (skipTaskbar), so a classic minimize would vanish with no way
    // back. Both the − and ✕ tuck the widget into the tray instead; bring it back from
    // the tray icon. Only the tray menu's "Quit" actually exits.
    hide_widget(&app);
}

#[tauri::command]
fn close_window(app: AppHandle) {
    hide_widget(&app);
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
    // Only the installed release build is allowed to register itself for
    // Windows startup. In a dev build (`tauri dev`) this is a no-op, otherwise
    // the debug exe — which loads the Vite dev server at localhost:5177 — would
    // overwrite the boot entry and show a "localhost refused the connection"
    // page at every startup. See the setup() hook for the same guard.
    #[cfg(debug_assertions)]
    {
        let _ = (&app, on);
        Ok(())
    }
    #[cfg(not(debug_assertions))]
    {
        use tauri_plugin_autostart::ManagerExt;
        let m = app.autolaunch();
        if on {
            m.enable().map_err(|e| e.to_string())
        } else {
            m.disable().map_err(|e| e.to_string())
        }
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

/// Bring the widget back from the tray: show + focus the main window, and re-dock the
/// bad-habits strip if it's enabled and a vault is linked.
fn show_widget(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.set_focus();
    }
    let state = app.state::<AppState>();
    let (strip_on, height, has_folder) = {
        let cfg = state.config.lock().unwrap();
        (
            cfg.bad_strip.show,
            cfg.bad_strip.height,
            !cfg.folder.trim().is_empty(),
        )
    };
    if strip_on && has_folder {
        if let (Some(main), Some(strip)) =
            (app.get_webview_window("main"), app.get_webview_window("strip"))
        {
            reposition_strip(&main, &strip, height);
            let _ = strip.show();
        }
    }
}

/// Tuck the widget into the tray (hide the main window and the strip). Not a quit — the
/// app keeps running in the background with only its tray icon.
fn hide_widget(app: &AppHandle) {
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.hide();
    }
    if let Some(strip) = app.get_webview_window("strip") {
        let _ = strip.hide();
    }
}

fn toggle_widget(app: &AppHandle) {
    let visible = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    if visible {
        hide_widget(app);
    } else {
        show_widget(app);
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
            "show" => toggle_widget(app),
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
        // left-click the tray icon to show/hide the widget (right-click opens the menu)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_widget(tray.app_handle());
            }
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
                // Only restore WHERE and HOW BIG — never visibility. The widget must
                // always come up visible, in the exact spot it was left, on every OS
                // launch (and tauri.conf no longer centers it, so this restore wins).
                .with_state_flags(StateFlags::POSITION | StateFlags::SIZE)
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
            open_url,
            set_onboard_window,
            locate_data_folder,
            create_data_folder,
            create_data_folder_in_vault,
            minimize_window,
            close_window
        ])
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            let cfg = config::load(&dir);

            let main = app.get_webview_window("main");
            if let Some(window) = &main {
                // Kill the native window shadow explicitly at runtime. The config
                // `shadow:false` is unreliable on transparent windows (it would leave a
                // rectangular drop shadow around the whole window), so we also call it
                // here; the per-card shadow is recreated in CSS instead.
                let _ = window.set_shadow(false);
                // stop Win11 drawing its bordered rounded frame (no border); the rounded
                // corners come from CSS instead (the glass's border-radius)
                gadget::set_rounded(window);
                gadget::set_opacity(window, cfg.opacity);
                if cfg.pinned {
                    gadget::set_pinned(window, true);
                } else {
                    let _ = window.set_always_on_bottom(false);
                }
                // The widget lives in the tray: a close request (Alt+F4, or a
                // programmatic close) must hide it, never quit. Quit is tray → "Quit".
                let close_handle = window.app_handle().clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        hide_widget(&close_handle);
                    }
                });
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

            // Sync the Windows autostart entry to the saved preference — but
            // only in the installed release build. A dev build must never touch
            // it: the debug exe points at the Vite dev server (localhost:5177),
            // so registering it would make Windows launch a broken
            // "localhost refused the connection" window at every boot.
            #[cfg(not(debug_assertions))]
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
