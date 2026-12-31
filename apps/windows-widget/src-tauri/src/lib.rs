use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow, WindowEvent,
};
use tauri_plugin_notification::NotificationExt;

mod config;
mod gadget;
mod link;
mod merge;
mod notify;
mod place;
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
fn set_config(app: AppHandle, window: WebviewWindow, state: State<AppState>, cfg: AppConfig) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    config::save(&dir, &cfg).map_err(|e| e.to_string())?;
    let moved = std::mem::replace(&mut *state.config.lock().unwrap(), cfg.clone()).folder != cfg.folder;
    if moved {
        // the phone's session goes on in the folder it began with
        app.state::<Arc<link::Link>>().nudge(link::Event::Restart);
    }
    // the widget and its settings are two windows on the same config
    let _ = app.emit("config-changed", serde_json::json!({ "from": window.label(), "cfg": cfg }));
    Ok(())
}

/// The settings, in a window of their own next to the widget, so that what they change is in
/// sight. Async: a window can't be created from a command that runs on the main thread.
#[tauri::command]
async fn open_settings(app: AppHandle) -> Result<(), String> {
    if let Some(open) = app.get_webview_window("settings") {
        let _ = open.unminimize();
        let _ = open.show();
        return open.set_focus().map_err(|e| e.to_string());
    }
    const WIDTH: f64 = 400.0;
    const GAP: f64 = 12.0;
    let mut height: f64 = 640.0;
    let mut place = None;
    if let Some(main) = app.get_webview_window("main") {
        if let (Ok(pos), Ok(size), Ok(Some(screen))) =
            (main.outer_position(), main.outer_size(), main.current_monitor())
        {
            let k = screen.scale_factor();
            let (left, top) = (screen.position().x as f64 / k, screen.position().y as f64 / k);
            let (right, bottom) = (
                left + screen.size().width as f64 / k,
                // the taskbar
                top + screen.size().height as f64 / k - 48.0,
            );
            let (x, y, w) = (pos.x as f64 / k, pos.y as f64 / k, size.width as f64 / k);
            height = height.min(bottom - top - 2.0 * GAP);
            // on the side with room for it; over the widget only when neither has
            let at = if right - (x + w) >= WIDTH + 2.0 * GAP {
                x + w + GAP
            } else if x - left >= WIDTH + 2.0 * GAP {
                x - GAP - WIDTH
            } else if right - (x + w) > x - left {
                right - WIDTH - GAP
            } else {
                left + GAP
            };
            let down = y.max(top + GAP).min(bottom - GAP - height);
            place = Some((at, down));
        }
    }
    let mut window = tauri::WebviewWindowBuilder::new(
        &app,
        "settings",
        tauri::WebviewUrl::App("settings.html".into()),
    )
    .title("xyz.log settings")
    .inner_size(WIDTH, height)
    .min_inner_size(320.0, 300.0)
    .decorations(false)
    .shadow(true)
    .background_color(tauri::window::Color(21, 21, 23, 255));
    window = match place {
        Some((x, y)) => window.position(x, y),
        None => window.center(),
    };
    window.build().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_files(state: State<AppState>) -> VaultFiles {
    let folder = state.config.lock().unwrap().folder.clone();
    vault::read_files(&folder)
}

/// `base` is the content the edit was made on; returns what ended up on disk, which
/// differs from `content` when something else had changed the file meanwhile.
#[tauri::command]
fn write_file(
    state: State<AppState>,
    link: State<Arc<link::Link>>,
    which: String,
    content: String,
    base: Option<String>,
) -> Result<String, String> {
    let folder = state.config.lock().unwrap().folder.clone();
    let out = vault::save_file(&folder, &which, &content, base.as_deref()).map_err(|e| e.to_string())?;
    link.nudge(link::Event::Local);
    Ok(out)
}

#[tauri::command]
fn link_status(link: State<Arc<link::Link>>) -> link::LinkStatus {
    link.current()
}

#[tauri::command]
fn link_enable(app: AppHandle, link: State<Arc<link::Link>>, on: bool) -> link::LinkStatus {
    link.set_enabled(on);
    let _ = app.emit("link-status", ());
    link.current()
}

/// Tell the page when the mouse comes to the window's top edge and when it goes: the top bar
/// opens there too, but the page gets no mouse events on the border that resizes the window.
fn watch_top_edge(window: WebviewWindow) {
    std::thread::spawn(move || {
        let mut was = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(200));
            let is = gadget::mouse_on_top_edge(&window);
            if is != was {
                was = is;
                let _ = window.emit("top-edge", is);
            }
        }
    });
}

/// `inside` and `above` the window's top edge, in the page's own pixels.
#[tauri::command]
fn mouse_near_top(window: WebviewWindow, inside: f64, above: f64) -> bool {
    let scale = window.scale_factor().unwrap_or(1.0);
    gadget::mouse_near_top(&window, (inside * scale).round() as i32, (above * scale).round() as i32)
}

/// Show a code that a phone without the vault can be linked with.
#[tauri::command]
fn pair_start(app: AppHandle, state: State<AppState>, link: State<Arc<link::Link>>) -> Result<link::LinkStatus, String> {
    let folder = state.config.lock().unwrap().folder.clone();
    let handle = app.clone();
    link::start_pairing(link.inner(), folder, move || {
        let _ = handle.emit("link-status", ());
    })
    .ok_or("the data folder can't be read")?;
    let _ = app.emit("link-status", ());
    Ok(link.current())
}

#[tauri::command]
fn pair_stop(link: State<Arc<link::Link>>) {
    link::stop_pairing(&link);
}

/// Go on without a vault, in the app's own folder. Returns it.
#[tauri::command]
fn leave_vault(app: AppHandle, state: State<AppState>) -> Result<String, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let folder = state.config.lock().unwrap().folder.clone();
    vault::leave_vault(&folder, &dir).map_err(|e| e.to_string())
}

/// Take what was done without a vault into `folder`.
#[tauri::command]
fn join_vault(app: AppHandle, folder: String) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    vault::join_vault(&folder, &dir).map_err(|e| e.to_string())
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
        window.state::<place::Keeper>().accept();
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
fn set_opacity(app: AppHandle, pct: u32) {
    if let Some(main) = app.get_webview_window("main") {
        gadget::set_opacity(&main, pct);
    }
}

#[tauri::command]
fn set_pinned(app: AppHandle, on: bool) {
    // asked for by the settings' window, meant for the widget
    if let Some(main) = app.get_webview_window("main") {
        gadget::set_pinned(&main, on);
    }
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
        if let Some(item) = app.try_state::<StartupItem>() {
            let _ = item.0.set_checked(on);
        }
        if on { m.enable() } else { m.disable() }.map_err(|e| e.to_string())
    }
}

/// The tray's "Launch on startup", kept in step with the switch in the settings.
struct StartupItem(CheckMenuItem<tauri::Wry>);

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
    if let Some(settings) = app.get_webview_window("settings") {
        let _ = settings.close();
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
    let (strip_on, startup_on) = {
        let state = app.state::<AppState>();
        let cfg = state.config.lock().unwrap();
        (cfg.bad_strip.show, cfg.autostart)
    };
    let show = MenuItem::with_id(app, "show", "Show / Hide", true, None::<&str>)?;
    let strip_item =
        CheckMenuItem::with_id(app, "strip", "Bad habits strip", true, strip_on, None::<&str>)?;
    let startup =
        CheckMenuItem::with_id(app, "startup", "Launch on startup", true, startup_on, None::<&str>)?;
    app.manage(StartupItem(startup.clone()));
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &strip_item, &startup, &quit])?;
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
            "startup" => {
                let state = app.state::<AppState>();
                let cfg = {
                    let mut cfg = state.config.lock().unwrap();
                    cfg.autostart = !cfg.autostart;
                    cfg.clone()
                };
                if let Ok(dir) = app.path().app_config_dir() {
                    let _ = config::save(&dir, &cfg);
                }
                let _ = set_autostart(app.clone(), cfg.autostart);
                let _ = app.emit("autostart-changed", cfg.autostart);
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

/// Watch the tracker files. Three `stat` calls five times a second cost nothing and work
/// on every drive, sync clients' virtual ones included, where change events don't.
fn start_watcher(app: AppHandle) {
    std::thread::spawn(move || {
        let mut last: u128 = 0;
        let mut round = 0u32;
        loop {
            std::thread::sleep(Duration::from_millis(200));
            let folder = app.state::<AppState>().config.lock().unwrap().folder.clone();
            if folder.trim().is_empty() {
                continue;
            }
            round = round.wrapping_add(1);
            if round % 15 == 0 {
                if let Ok(dir) = app.path().app_config_dir() {
                    vault::heal_conflicts(&folder, &dir);
                }
            }
            let sig = vault::signature(&folder);
            if last != 0 && sig != last {
                let _ = app.emit("vault-changed", ());
                app.state::<Arc<link::Link>>().nudge(link::Event::Local);
            }
            last = sig;
        }
    });
}

fn start_link(app: AppHandle) {
    let link = app.state::<Arc<link::Link>>().inner().clone();
    let folder_app = app.clone();
    std::thread::spawn(move || {
        link::run(
            link,
            move || folder_app.state::<AppState>().config.lock().unwrap().folder.clone(),
            move |vault_written| {
                if vault_written {
                    let _ = app.emit("vault-changed", ());
                }
                let _ = app.emit("link-status", ());
            },
        )
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
            open_settings,
            read_files,
            write_file,
            link_status,
            link_enable,
            mouse_near_top,
            pair_start,
            pair_stop,
            leave_vault,
            join_vault,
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
                // where and how big the user left it (the strip docks under it by itself)
                let keeper = place::Keeper::new(&dir);
                keeper.restore(window);
                app.manage(keeper);
                place::check_later(app.handle());
                gadget::set_opacity(window, cfg.opacity);
                if cfg.pinned {
                    gadget::set_pinned(window, true);
                } else {
                    let _ = window.set_always_on_bottom(false);
                }
                watch_top_edge(window.clone());
                // The widget lives in the tray: a close request (Alt+F4, or a
                // programmatic close) must hide it, never quit. Quit is tray → "Quit".
                let close_handle = window.app_handle().clone();
                window.on_window_event(move |event| {
                    match event {
                        WindowEvent::CloseRequested { api, .. } => {
                            api.prevent_close();
                            hide_widget(&close_handle);
                        }
                        WindowEvent::Moved(_) | WindowEvent::Resized(_) => place::changed(&close_handle),
                        _ => {}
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
            app.manage(Arc::new(link::Link::new(dir.clone())));

            build_tray(app)?;
            start_scheduler(app.handle().clone());
            start_watcher(app.handle().clone());
            start_link(app.handle().clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start the xyz.log widget");
}
