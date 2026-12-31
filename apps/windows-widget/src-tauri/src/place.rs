//! Where the widget is and how big. Only a change made by hand counts: a computer that is
//! starting up, a screen that comes and goes or a new graphics driver may move or stretch the
//! window too, and then it goes back to where the user had left it.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::SeqCst};
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

/// In physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

pub struct Keeper {
    file: PathBuf,
    /// where the user wants it; None until the first time it stays still
    want: Mutex<Option<Place>>,
    /// how many times it was moved or resized: once it is still, the last one matters
    moves: AtomicU64,
    /// one of the changes since it was last still was the user's
    by_hand: AtomicBool,
    /// times in a row it was put back without staying there
    tries: AtomicU32,
}

/// The saved place; before 0.3 a plugin kept it, in a file of its own.
fn read(dir: &Path) -> Option<Place> {
    let text = |f: &str| std::fs::read_to_string(dir.join(f)).ok();
    let own = text("place.json").and_then(|s| serde_json::from_str::<Place>(&s).ok());
    own.or_else(|| {
        let old: serde_json::Value = serde_json::from_str(&text(".window-state.json")?).ok()?;
        serde_json::from_value(old.get("main")?.clone()).ok()
    })
    .filter(|p| p.width > 0 && p.height > 0)
}

fn now(w: &WebviewWindow) -> Option<Place> {
    if w.is_minimized().unwrap_or(false) {
        return None;
    }
    let (at, size) = (w.outer_position().ok()?, w.outer_size().ok()?);
    Some(Place { x: at.x, y: at.y, width: size.width, height: size.height })
}

/// Whether some of it would be on a screen that is there now.
fn in_sight(w: &WebviewWindow, p: Place) -> bool {
    w.available_monitors().unwrap_or_default().iter().any(|m| {
        let (at, size) = (m.position(), m.size());
        p.x < at.x + size.width as i32
            && p.x + p.width as i32 > at.x
            && p.y < at.y + size.height as i32
            && p.y + p.height as i32 > at.y
    })
}

fn put(w: &WebviewWindow, p: Place) {
    let _ = w.set_position(PhysicalPosition::new(p.x, p.y));
    let _ = w.set_size(PhysicalSize::new(p.width, p.height));
}

/// A window is moved and stretched with a mouse button held, or with Windows + arrows.
fn hand_on_it() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_LWIN, VK_RBUTTON, VK_RWIN};
        return [VK_LBUTTON, VK_RBUTTON, VK_LWIN, VK_RWIN]
            .iter()
            .any(|k| unsafe { GetAsyncKeyState(k.0 as i32) } < 0);
    }
    #[allow(unreachable_code)]
    true
}

impl Keeper {
    pub fn new(dir: &Path) -> Self {
        Keeper {
            file: dir.join("place.json"),
            want: Mutex::new(read(dir)),
            moves: AtomicU64::new(0),
            by_hand: AtomicBool::new(false),
            tries: AtomicU32::new(0),
        }
    }

    /// At the start.
    pub fn restore(&self, w: &WebviewWindow) {
        if let Some(p) = *self.want.lock().unwrap() {
            if in_sight(w, p) {
                put(w, p);
            }
        }
    }

    /// The app itself gave the window a new size, and that one is to be kept.
    pub fn accept(&self) {
        self.by_hand.store(true, SeqCst);
    }

    /// It has been still for a moment. `ready`: there is a vault, and not the setup's window.
    fn settle(&self, w: &WebviewWindow, ready: bool) {
        let by_hand = self.by_hand.swap(false, SeqCst);
        let Some(is) = now(w).filter(|_| ready) else { return };
        let mut want = self.want.lock().unwrap();
        if *want == Some(is) {
            self.tries.store(0, SeqCst);
        } else if by_hand || want.is_none() {
            *want = Some(is);
            self.tries.store(0, SeqCst);
            if let Ok(s) = serde_json::to_string(&is) {
                let _ = std::fs::write(&self.file, s);
            }
        } else if let Some(p) = want.filter(|p| in_sight(w, *p)) {
            // not forever: something may be holding it where it is
            if self.tries.fetch_add(1, SeqCst) < 5 {
                put(w, p);
            }
        }
    }
}

/// The window moved, was resized, or may have been. Written down as soon as it stays still: a
/// computer that is shut down, or an update, doesn't let the app do it on its way out.
pub fn changed(app: &AppHandle) {
    check(app, Duration::from_millis(600));
}

/// Look again once the desktop has had time to start: not every change is announced.
pub fn check_later(app: &AppHandle) {
    for s in [3, 12, 40] {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(s));
            check(&app, Duration::from_millis(100));
        });
    }
}

fn check(app: &AppHandle, still_for: Duration) {
    let keeper = app.state::<Keeper>();
    if hand_on_it() {
        keeper.by_hand.store(true, SeqCst);
    }
    let mine = keeper.moves.fetch_add(1, SeqCst) + 1;
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(still_for);
        let keeper = app.state::<Keeper>();
        if keeper.moves.load(SeqCst) == mine {
            if let Some(w) = app.get_webview_window("main") {
                let ready = !app.state::<crate::AppState>().config.lock().unwrap().folder.trim().is_empty();
                keeper.settle(&w, ready);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_old_file_is_still_read_until_there_is_a_new_one() {
        let d = std::env::temp_dir().join(format!("xyzlog-place-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        assert_eq!(read(&d), None);
        let old = r#"{"main":{"width":846,"height":413,"x":1096,"y":0,"prev_x":1,"prev_y":2,"maximized":false,"visible":true,"decorated":true,"fullscreen":false}}"#;
        std::fs::write(d.join(".window-state.json"), old).unwrap();
        assert_eq!(read(&d), Some(Place { x: 1096, y: 0, width: 846, height: 413 }));
        std::fs::write(d.join("place.json"), r#"{"x":-5,"y":3,"width":700,"height":300}"#).unwrap();
        assert_eq!(read(&d), Some(Place { x: -5, y: 3, width: 700, height: 300 }));
    }
}
