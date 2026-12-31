//! "Desktop gadget" behavior on Windows: window opacity and pinning to the
//! wallpaper layer (WorkerW) so the widget stays visible even with "show desktop"
//! and doesn't appear in the taskbar (skip_taskbar + alwaysOnBottom are already
//! set in tauri.conf.json).
//!
//! NB: the Win32 APIs change between versions of the `windows` crate; if the build
//! reports signature differences, this is where to align them. Outside Windows all
//! functions are no-ops, so the code stays cross-platform.

use tauri::WebviewWindow;

pub fn set_opacity(window: &WebviewWindow, pct: u32) {
    #[cfg(windows)]
    {
        if let Ok(h) = window.hwnd() {
            win::set_opacity(h.0 as isize, pct);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (window, pct);
    }
}

/// Round the window's corners at the OS level (Windows 11). A borderless,
/// transparent, shadow-less window gets square corners from DWM; CSS rounding of
/// the glass alone reads as square on the real window, so we ask DWM to round the
/// actual window region — the native Win11 round the widget had before its shadow
/// was turned off.
pub fn set_rounded(window: &WebviewWindow) {
    #[cfg(windows)]
    {
        if let Ok(h) = window.hwnd() {
            win::set_rounded(h.0 as isize);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = window;
    }
}

/// Whether the mouse rests on the window's top edge, no button held. The page can't tell: the
/// last few pixels belong to the border that resizes the window, and there it hears nothing.
pub fn mouse_on_top_edge(window: &WebviewWindow) -> bool {
    #[cfg(windows)]
    if let Ok(h) = window.hwnd() {
        return win::mouse_on_top_edge(h.0 as isize);
    }
    let _ = window;
    false
}

/// Whether the mouse, no button held, is on the window's top `inside` pixels or up to `above`
/// pixels over them: a hand that goes for the top bar easily shoots past the edge.
pub fn mouse_near_top(window: &WebviewWindow, inside: i32, above: i32) -> bool {
    #[cfg(windows)]
    if let Ok(h) = window.hwnd() {
        return win::mouse_near_top(h.0 as isize, inside, above);
    }
    let _ = (window, inside, above);
    false
}

pub fn set_pinned(window: &WebviewWindow, on: bool) {
    // in gadget mode the window stays at the bottom (on the desktop); turning it
    // off makes it normal again. The taskbar icon is kept so it's never "lost".
    let _ = window.set_always_on_bottom(on);
    #[cfg(windows)]
    {
        if let Ok(h) = window.hwnd() {
            win::set_pinned(h.0 as isize, on);
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (window, on);
    }
}

#[cfg(windows)]
mod win {
    use std::sync::atomic::{AtomicIsize, Ordering};
    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{BOOL, COLORREF, HWND, LPARAM, POINT, RECT, TRUE, WPARAM};
    use windows::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND,
        DWM_WINDOW_CORNER_PREFERENCE,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetCursorPos, GetWindowRect, IsChild, SendMessageTimeoutW,
        SetParent, WindowFromPoint, SMTO_NORMAL,
    };

    pub fn set_rounded(hwnd: isize) {
        let hwnd = HWND(hwnd as *mut _);
        // Win11 paints its 1px light system border as part of the ROUNDED-corner FRAME,
        // and neither DWMWA_BORDER_COLOR nor a SetWindowRgn region suppresses it on a
        // per-pixel-transparent window (the region actually makes Windows draw a frame
        // around it). So we tell DWM NOT to round the window at all — no frame, no border
        // — and let the rounded look come from CSS (the cards' radius and, on hover, the
        // glass's border-radius), which composites fine on a transparent window and leaves
        // the window edge see-through. BORDER_COLOR=NONE stays as belt-and-suspenders.
        let pref: DWM_WINDOW_CORNER_PREFERENCE = DWMWCP_DONOTROUND;
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &pref as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<DWM_WINDOW_CORNER_PREFERENCE>() as u32,
            );
            let border_none = COLORREF(0xFFFF_FFFE);
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR,
                &border_none as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<COLORREF>() as u32,
            );
        }
    }

    /// held: the window is being resized or something is dragged over it
    unsafe fn button_held() -> bool {
        [VK_LBUTTON, VK_RBUTTON].iter().any(|k| GetAsyncKeyState(k.0 as i32) < 0)
    }

    pub fn mouse_near_top(hwnd: isize, inside: i32, above: i32) -> bool {
        let hwnd = HWND(hwnd as *mut _);
        let (mut p, mut r) = (POINT::default(), RECT::default());
        unsafe {
            if GetCursorPos(&mut p).is_err() || GetWindowRect(hwnd, &mut r).is_err() || button_held() {
                return false;
            }
            p.x >= r.left
                && p.x < r.right
                && p.y >= r.top - above
                && p.y < r.top + inside
                // on it, not on another window in front of it
                && (p.y < r.top || IsChild(hwnd, WindowFromPoint(p)).as_bool())
        }
    }

    pub fn mouse_on_top_edge(hwnd: isize) -> bool {
        let hwnd = HWND(hwnd as *mut _);
        let (mut p, mut r) = (POINT::default(), RECT::default());
        unsafe {
            if GetCursorPos(&mut p).is_err() || GetWindowRect(hwnd, &mut r).is_err() {
                return false;
            }
            // the border's sides are as tall as the window: only its top counts
            if p.x < r.left || p.x >= r.right || p.y < r.top || p.y >= r.top + 16 {
                return false;
            }
            if button_held() {
                return false;
            }
            // tauri's own border, unless another window is in front of it
            let under = WindowFromPoint(p);
            let mut class = [0u16; 64];
            let n = GetClassNameW(under, &mut class) as usize;
            IsChild(hwnd, under).as_bool() && String::from_utf16_lossy(&class[..n]) == "TAURI_DRAG_RESIZE_BORDERS"
        }
    }

    static WORKERW: AtomicIsize = AtomicIsize::new(0);

    pub fn set_opacity(hwnd: isize, pct: u32) {
        // Opacity is applied in CSS now: the cards' glass fill uses --xl-opacity, so
        // the window stays fully per-pixel transparent. A window-wide layered alpha
        // (LWA_ALPHA) would veil the ENTIRE rectangle — including the area behind the
        // cards that must stay truly see-through — so it is deliberately not applied.
        let _ = (hwnd, pct);
    }

    unsafe extern "system" fn enum_proc(top: HWND, _l: LPARAM) -> BOOL {
        let shell = FindWindowExW(top, HWND(std::ptr::null_mut()), w!("SHELLDLL_DefView"), PCWSTR::null());
        if let Ok(sh) = shell {
            if !sh.0.is_null() {
                if let Ok(worker) =
                    FindWindowExW(HWND(std::ptr::null_mut()), top, w!("WorkerW"), PCWSTR::null())
                {
                    WORKERW.store(worker.0 as isize, Ordering::SeqCst);
                }
            }
        }
        TRUE
    }

    pub fn set_pinned(hwnd: isize, on: bool) {
        let hwnd = HWND(hwnd as *mut _);
        unsafe {
            if on {
                // ask Progman to create the WorkerW behind the desktop icons
                if let Ok(progman) = FindWindowW(w!("Progman"), PCWSTR::null()) {
                    let mut res: usize = 0;
                    let _ = SendMessageTimeoutW(
                        progman,
                        0x052C,
                        WPARAM(0),
                        LPARAM(0),
                        SMTO_NORMAL,
                        1000,
                        Some(&mut res as *mut usize),
                    );
                }
                WORKERW.store(0, Ordering::SeqCst);
                let _ = EnumWindows(Some(enum_proc), LPARAM(0));
                let w = WORKERW.load(Ordering::SeqCst);
                if w != 0 {
                    let _ = SetParent(hwnd, HWND(w as *mut _));
                }
            } else {
                // detach from the wallpaper: back to a normal window (still at the bottom)
                let _ = SetParent(hwnd, HWND(std::ptr::null_mut()));
            }
        }
    }
}
