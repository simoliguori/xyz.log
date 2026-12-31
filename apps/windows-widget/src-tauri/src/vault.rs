use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use crate::merge;

/// Serialises every read-merge-write on the tracker files (UI writes, phone link,
/// conflict clean-up), so none of them works on stale content.
static IO: Mutex<()> = Mutex::new(());

pub fn lock() -> MutexGuard<'static, ()> {
    IO.lock().unwrap_or_else(|e| e.into_inner())
}

/// The three tracker files as raw text (parsing happens on the frontend).
#[derive(Debug, Clone, Serialize)]
pub struct VaultFiles {
    pub habits: String,
    pub log: String,
    pub todo: String,
}

pub const HABITS_FILE: &str = "Habits.md";
pub const LOG_FILE: &str = "Habit Log.md";
pub const TODO_FILE: &str = "Todo.md";

fn file_name(which: &str) -> Option<&'static str> {
    match which {
        "habits" => Some(HABITS_FILE),
        "log" => Some(LOG_FILE),
        "todo" => Some(TODO_FILE),
        _ => None,
    }
}

pub fn file_path(folder: &str, which: &str) -> Option<PathBuf> {
    let name = file_name(which)?;
    if folder.trim().is_empty() {
        return None;
    }
    Some(Path::new(folder).join(name))
}

fn read_or_empty(folder: &str, name: &str) -> String {
    if folder.trim().is_empty() {
        return String::new();
    }
    std::fs::read_to_string(Path::new(folder).join(name)).unwrap_or_default()
}

pub fn read_files(folder: &str) -> VaultFiles {
    VaultFiles {
        habits: read_or_empty(folder, HABITS_FILE),
        log: read_or_empty(folder, LOG_FILE),
        todo: read_or_empty(folder, TODO_FILE),
    }
}

/// One tracker file's text, or None when it can't be read. A file caught empty is read
/// again: another program may be half-way through rewriting it.
pub fn read_file(folder: &str, which: &str) -> Option<String> {
    let path = file_path(folder, which)?;
    let text = std::fs::read_to_string(&path).ok()?;
    if text.is_empty() {
        std::thread::sleep(std::time::Duration::from_millis(40));
        return std::fs::read_to_string(&path).ok();
    }
    Some(text)
}

/// Write the UI's new content of a file. `base` is what that content was derived from:
/// if the disk has moved on meanwhile (phone, Obsidian, a sync client) the two are
/// merged instead of overwritten. Returns what is now on disk.
pub fn save_file(folder: &str, which: &str, content: &str, base: Option<&str>) -> std::io::Result<String> {
    let _guard = lock();
    let disk = read_file(folder, which).unwrap_or_default();
    let merged = match base {
        Some(b) if disk != b && !disk.trim().is_empty() => merge::merge3(Some(b), &disk, content),
        _ => content.to_string(),
    };
    if merged != disk {
        write_file(folder, which, &merged)?;
    }
    Ok(merged)
}

/// Keep a copy of a file before something other than the user's own edit rewrites it
/// (the 20 latest per file, in the app's config folder).
pub fn backup(config_dir: &Path, which: &str, content: &str) {
    if content.trim().is_empty() {
        return;
    }
    let dir = config_dir.join("backups");
    let _ = std::fs::create_dir_all(&dir);
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S%3f");
    let _ = std::fs::write(dir.join(format!("{which}-{stamp}.md")), content);
    let prefix = format!("{which}-");
    let mut old: Vec<PathBuf> = std::fs::read_dir(&dir)
        .map(|d| d.flatten().map(|e| e.path()).collect())
        .unwrap_or_default();
    old.retain(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(&prefix)));
    old.sort();
    for p in old.iter().rev().skip(20) {
        let _ = std::fs::remove_file(p);
    }
}

/// Which tracker file a sync client's conflict copy belongs to:
/// `Todo (PC's conflicted copy 2026-12-30).md` (Dropbox), `Todo (Conflicted copy …).md`
/// (Obsidian Sync), `Todo.sync-conflict-…md` (Syncthing), `Todo (copia in conflitto …).md`.
fn conflict_of(name: &str) -> Option<&'static str> {
    let low = name.to_lowercase();
    if !low.ends_with(".md") || !(low.contains("conflict") || low.contains("conflitto")) {
        return None;
    }
    ["habits", "log", "todo"].into_iter().find(|w| {
        let stem = file_name(w).unwrap().trim_end_matches(".md").to_lowercase();
        low.strip_prefix(&stem).is_some_and(|rest| rest.starts_with([' ', '.', '-', '_', '(']))
    })
}

/// Fold what a sync client left behind into the real files: conflict copies are merged
/// (nothing either copy has is dropped) and moved to the backups, git conflict markers
/// are resolved. Returns true when a tracker file changed.
pub fn heal_conflicts(folder: &str, config_dir: &Path) -> bool {
    let mut changed = false;
    let _guard = lock();
    for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Some(which) = conflict_of(&name) else { continue };
        // still being written by the sync client: next round
        let settled = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
        if settled.is_some_and(|age| age.as_secs() < 3) {
            continue;
        }
        let Ok(copy) = std::fs::read_to_string(entry.path()) else { continue };
        let disk = read_file(folder, which).unwrap_or_default();
        if disk.trim().is_empty() {
            continue; // the real file isn't there (yet): leave everything as it is
        }
        let merged = if copy.trim().is_empty() { disk.clone() } else { merge::merge3(None, &disk, &copy) };
        if merged != disk {
            backup(config_dir, which, &disk);
            if write_file(folder, which, &merged).is_err() {
                continue;
            }
            changed = true;
        }
        let keep = config_dir.join("backups").join("conflicts");
        let _ = std::fs::create_dir_all(&keep);
        if std::fs::write(keep.join(&name), &copy).is_ok() {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    for which in ["habits", "log", "todo"] {
        let Some(disk) = read_file(folder, which) else { continue };
        if let Some(healed) = merge::heal_markers(&disk) {
            backup(config_dir, which, &disk);
            changed |= write_file(folder, which, &healed).is_ok();
        }
    }
    changed
}

pub fn write_file(folder: &str, which: &str, content: &str) -> std::io::Result<()> {
    let path = file_path(folder, which).ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::InvalidInput, "invalid folder or file")
    })?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(path, content)
}

/// Search the vault for a folder named "xyz.log" (recursive, limited depth,
/// skipping hidden folders and node_modules). Returns the path of the first found.
pub fn locate_data_folder(vault: &str) -> Option<String> {
    if vault.trim().is_empty() {
        return None;
    }
    let mut stack = vec![(Path::new(vault).to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let p = entry.path();
            if !p.is_dir() {
                continue;
            }
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name.eq_ignore_ascii_case("xyz.log") {
                return Some(p.to_string_lossy().to_string());
            }
            if depth < 5 && !name.starts_with('.') && name != "node_modules" {
                stack.push((p, depth + 1));
            }
        }
    }
    None
}

/// Create `<parent>/xyz.log` with the three tracker files (if missing). Returns the path.
pub fn create_data_folder(parent: &str) -> std::io::Result<String> {
    let dir = Path::new(parent).join("xyz.log");
    std::fs::create_dir_all(&dir)?;
    let seed = |name: &str, content: &str| -> std::io::Result<()> {
        let f = dir.join(name);
        if !f.exists() {
            std::fs::write(f, content)?;
        }
        Ok(())
    };
    seed(HABITS_FILE, "---\nhabits:\n---\n\n# Habits\n")?;
    seed(LOG_FILE, "# Habit history\n\n")?;
    seed(TODO_FILE, "# Todo\n\n")?;
    Ok(dir.to_string_lossy().to_string())
}

/* ---------------------------- without a vault ---------------------------- */

/// The data folder when there is no vault: the app's own.
fn own_folder(config_dir: &Path) -> PathBuf {
    config_dir.join("data").join("xyz.log")
}

/// What the app's own folder was copied from, and what was in it then.
fn copied(config_dir: &Path) -> PathBuf {
    config_dir.join("data").join("copied")
}

fn copy_attachments(from: &Path, to: &Path) {
    let to = to.join("attachments");
    for e in std::fs::read_dir(from.join("attachments")).into_iter().flatten().flatten() {
        let dest = to.join(e.file_name());
        if e.path().is_file() && !dest.exists() {
            let _ = std::fs::create_dir_all(&to);
            let _ = std::fs::copy(e.path(), dest);
        }
    }
}

/// Go on without a vault: what `from` holds (if there is one) is copied into the app's own
/// folder, and the vault stays as it is. Returns that folder.
pub fn leave_vault(from: &str, config_dir: &Path) -> std::io::Result<String> {
    let own = own_folder(config_dir);
    if Path::new(from) == own {
        return Ok(from.to_string());
    }
    let _guard = lock();
    let own_s = create_data_folder(&own.parent().unwrap().to_string_lossy())?;
    if from.trim().is_empty() || !Path::new(from).is_dir() {
        return Ok(own_s);
    }
    let mark = copied(config_dir);
    std::fs::create_dir_all(&mark)?;
    for k in ["habits", "log", "todo"] {
        let now = match file_path(from, k).map(std::fs::read_to_string) {
            Some(Ok(t)) => t,
            Some(Err(e)) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
            _ => String::new(),
        };
        // the folder may still hold what was there the last time
        backup(config_dir, k, &read_file(&own_s, k).unwrap_or_default());
        write_file(&own_s, k, &now)?;
        std::fs::write(mark.join(format!("{k}.md")), &now)?;
    }
    std::fs::write(mark.join("from.txt"), from)?;
    copy_attachments(Path::new(from), &own);
    Ok(own_s)
}

/// Back to a vault: what was done without one goes into its data folder, next to what that
/// folder holds. If it is the one the data came from, only what changed since.
pub fn join_vault(folder: &str, config_dir: &Path) -> std::io::Result<()> {
    let own = own_folder(config_dir);
    if Path::new(folder) == own || !own.is_dir() {
        return Ok(());
    }
    let own_s = own.to_string_lossy().to_string();
    let _guard = lock();
    let mark = copied(config_dir);
    let same = std::fs::read_to_string(mark.join("from.txt")).is_ok_and(|f| Path::new(&f) == Path::new(folder));
    for k in ["habits", "log", "todo"] {
        let mine = read_file(&own_s, k).unwrap_or_default();
        let disk = read_file(folder, k).unwrap_or_default();
        let base = same.then(|| std::fs::read_to_string(mark.join(format!("{k}.md"))).ok()).flatten();
        let merged = if mine.trim().is_empty() {
            disk.clone()
        } else if disk.trim().is_empty() {
            mine
        } else {
            merge::merge3(base.as_deref(), &disk, &mine)
        };
        if merged != disk {
            backup(config_dir, k, &disk);
            write_file(folder, k, &merged)?;
        }
    }
    copy_attachments(&own, Path::new(folder));
    Ok(())
}

/// Obsidian's configured attachment folder, resolved to an absolute path inside
/// the vault. Reads `.obsidian/app.json` → `attachmentFolderPath`:
///   "" / "/"            → the vault root (no dedicated attachment folder)
///   "./" or "./sub"     → note-relative; no note here, so best-effort to the
///                         vault root (+ "sub")
///   "name" / "a/b"      → that folder, relative to the vault root
/// Falls back to the vault root when the setting is missing or unreadable.
pub fn attachment_base(vault: &str) -> PathBuf {
    let root = Path::new(vault).to_path_buf();
    let rel = std::fs::read_to_string(root.join(".obsidian").join("app.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| {
            v.get("attachmentFolderPath")
                .and_then(|p| p.as_str())
                .map(|s| s.to_string())
        })
        .unwrap_or_default();
    let rel = rel.trim();
    if rel.is_empty() || rel == "/" {
        return root;
    }
    // note-relative settings have no note to anchor to here: drop the "./"
    let rel = rel.strip_prefix("./").unwrap_or(rel).trim_matches('/');
    if rel.is_empty() {
        return root;
    }
    root.join(rel)
}

/// Create the data folder inside the vault's Obsidian attachment folder
/// (`<vault>/<attachmentFolderPath>/xyz.log`), creating the attachment folder
/// itself if it's missing. Falls back to the vault root when no attachment
/// folder is configured. Returns the created folder's path.
pub fn create_data_folder_in_vault(vault: &str) -> std::io::Result<String> {
    if vault.trim().is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "no vault",
        ));
    }
    let base = attachment_base(vault);
    std::fs::create_dir_all(&base)?;
    create_data_folder(&base.to_string_lossy())
}

/// Read Obsidian's accent color by walking up from the data folder until it finds
/// `.obsidian/appearance.json`. Returns a `#rrggbb` hex or None.
pub fn obsidian_accent(folder: &str) -> Option<String> {
    if folder.trim().is_empty() {
        return None;
    }
    let mut dir = Path::new(folder).to_path_buf();
    for _ in 0..8 {
        let candidate = dir.join(".obsidian").join("appearance.json");
        if candidate.exists() {
            let txt = std::fs::read_to_string(&candidate).ok()?;
            let v: serde_json::Value = serde_json::from_str(&txt).ok()?;
            let acc = v.get("accentColor")?;
            if let Some(s) = acc.as_str() {
                let s = s.trim();
                if s.starts_with('#') && (s.len() == 7 || s.len() == 4) {
                    return Some(s.to_string());
                }
                return None; // "" or unsupported format: use the default
            } else if acc.is_object() {
                let h = acc.get("h")?.as_f64()?;
                let s = acc.get("s")?.as_f64()?;
                let l = acc.get("l")?.as_f64()?;
                return Some(hsl_to_hex(h, s, l));
            }
            return None;
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

fn hsl_to_hex(h: f64, s: f64, l: f64) -> String {
    let s = s / 100.0;
    let l = l / 100.0;
    let c = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let hp = (h % 360.0) / 60.0;
    let x = c * (1.0 - (hp % 2.0 - 1.0).abs());
    let (r1, g1, b1) = match hp as i32 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    let m = l - c / 2.0;
    let to = |v: f64| ((v + m) * 255.0).round().clamp(0.0, 255.0) as u8;
    format!("#{:02x}{:02x}{:02x}", to(r1), to(g1), to(b1))
}

/// Combined mtime of the three files, for polling external changes.
pub fn signature(folder: &str) -> u128 {
    let mut sig: u128 = 0;
    for name in [HABITS_FILE, LOG_FILE, TODO_FILE] {
        if let Ok(meta) = std::fs::metadata(Path::new(folder).join(name)) {
            if let Ok(modified) = meta.modified() {
                if let Ok(dur) = modified.duration_since(std::time::UNIX_EPOCH) {
                    sig = sig.wrapping_add(dur.as_millis());
                }
            }
            sig = sig.wrapping_add(meta.len() as u128);
        }
    }
    sig
}

/// The vault root: the first folder from `folder` upwards that holds `.obsidian`.
fn vault_root(folder: &str) -> Option<PathBuf> {
    if folder.trim().is_empty() {
        return None;
    }
    let mut dir = Path::new(folder).to_path_buf();
    for _ in 0..8 {
        if dir.join(".obsidian").is_dir() {
            return Some(dir);
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

/// Percent-encode a URL query value (RFC 3986 unreserved characters kept).
fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(b as char),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Open a vault note in Obsidian through its `obsidian://` URL scheme.
/// `note` is the path relative to the vault, without `.md` (as in `## [[Note]]`).
pub fn open_note(folder: &str, note: &str) -> std::io::Result<()> {
    let url = match vault_root(folder) {
        Some(root) => {
            let rel: PathBuf = format!("{note}.md").split('/').collect();
            format!("obsidian://open?path={}", url_encode(&root.join(rel).to_string_lossy()))
        }
        // vault not found: let Obsidian resolve the path in the last open vault
        None => format!("obsidian://open?file={}", url_encode(note)),
    };
    #[cfg(windows)]
    let mut cmd = std::process::Command::new("explorer");
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(url).spawn().map(|_| ())
}

/// Open an http(s) URL in the user's default browser (used by the import
/// guide and by the links in tasks). Not through `explorer`, as `open_note` does: it takes
/// an address with a `?` or a `#` for a folder and opens Documents.
pub fn open_url(url: &str) -> std::io::Result<()> {
    #[cfg(windows)]
    let mut cmd = std::process::Command::new("rundll32");
    #[cfg(windows)]
    cmd.arg("url.dll,FileProtocolHandler");
    #[cfg(target_os = "macos")]
    let mut cmd = std::process::Command::new("open");
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = std::process::Command::new("xdg-open");
    cmd.arg(url).spawn().map(|_| ())
}

/* ---------------------------- media attachments ---------------------------- */

/// Copy raw bytes into `<folder>/attachments/<name>` (deduping the filename) and
/// return the vault-relative path, e.g. "attachments/photo.png".
pub fn attach_media(folder: &str, name: &str, data: &[u8]) -> std::io::Result<String> {
    if folder.trim().is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "no data folder",
        ));
    }
    let dir = Path::new(folder).join("attachments");
    std::fs::create_dir_all(&dir)?;
    let safe = sanitize_name(name);
    let (stem, ext) = split_ext(&safe);
    let mut target = dir.join(&safe);
    let mut i = 2;
    while target.exists() {
        let cand = if ext.is_empty() {
            format!("{stem}-{i}")
        } else {
            format!("{stem}-{i}.{ext}")
        };
        target = dir.join(cand);
        i += 1;
    }
    std::fs::write(&target, data)?;
    let fname = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&safe)
        .to_string();
    Ok(format!("attachments/{fname}"))
}

/// Read a vault-relative attachment and return it as a `data:` URL for the webview.
pub fn media_data_url(folder: &str, rel: &str) -> std::io::Result<String> {
    if folder.trim().is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "no data folder",
        ));
    }
    let bytes = std::fs::read(Path::new(folder).join(rel))?;
    Ok(format!("data:{};base64,{}", mime_of(rel), b64_encode(&bytes)))
}

/// Keep only the final path component and drop characters illegal in a filename.
fn sanitize_name(name: &str) -> String {
    let base = name.rsplit(['/', '\u{5c}']).next().unwrap_or(name);
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' => '_',
            c if (c as u32) < 0x20 => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').to_string();
    if trimmed.is_empty() {
        "file".to_string()
    } else {
        trimmed
    }
}

fn split_ext(name: &str) -> (String, String) {
    match name.rfind('.') {
        Some(i) if i > 0 && i < name.len() - 1 => {
            (name[..i].to_string(), name[i + 1..].to_string())
        }
        _ => (name.to_string(), String::new()),
    }
}

fn mime_of(name: &str) -> &'static str {
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

/// Minimal standard base64 encoder (no external crate).
fn b64_encode(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0];
        let b1 = *chunk.get(1).unwrap_or(&0);
        let b2 = *chunk.get(2).unwrap_or(&0);
        let n = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);
        out.push(T[((n >> 18) & 63) as usize] as char);
        out.push(T[((n >> 12) & 63) as usize] as char);
        out.push(if chunk.len() > 1 {
            T[((n >> 6) & 63) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            T[(n & 63) as usize] as char
        } else {
            '='
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("xyzlog-vault-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("v")).unwrap();
        d
    }

    #[test]
    fn leaving_the_vault_and_coming_back_loses_nothing() {
        let d = temp("own");
        let (v, cfg) = (d.join("v").to_string_lossy().to_string(), d.join("cfg"));
        write_file(&v, "habits", "---\nlink: 0123456789abcdef\nhabits:\n---\n").unwrap();
        write_file(&v, "todo", "- [ ] a\n- [ ] b\n").unwrap();
        attach_media(&v, "p.png", b"x").unwrap();
        let own = leave_vault(&v, &cfg).unwrap();
        assert_eq!(read_file(&own, "todo").unwrap(), "- [ ] a\n- [ ] b\n");
        assert_eq!(read_file(&own, "habits"), read_file(&v, "habits"));
        assert!(Path::new(&own).join("attachments/p.png").exists());
        // done without the vault: one task removed, one added; meanwhile another one in the vault
        write_file(&own, "todo", "- [ ] b\n- [ ] mine\n").unwrap();
        write_file(&v, "todo", "- [ ] a\n- [ ] b\n- [ ] theirs\n").unwrap();
        join_vault(&v, &cfg).unwrap();
        assert_eq!(read_file(&v, "todo").unwrap(), "- [ ] b\n- [ ] theirs\n- [ ] mine\n");
        // into a vault that has nothing to do with it: everything there stays
        let other = create_data_folder(&d.join("other").to_string_lossy()).unwrap();
        write_file(&other, "todo", "# Todo\n\n- [ ] x\n").unwrap();
        join_vault(&other, &cfg).unwrap();
        let both = read_file(&other, "todo").unwrap();
        assert!(["- [ ] x", "- [ ] b", "- [ ] mine"].iter().all(|l| both.contains(l)), "{both}");
        // away again: a clean copy, not what was left there
        leave_vault(&v, &cfg).unwrap();
        assert_eq!(read_file(&own, "todo"), read_file(&v, "todo"));
        // and from nothing at all: an empty one
        let fresh = leave_vault("", &d.join("cfg2")).unwrap();
        assert!(read_file(&fresh, "habits").unwrap().starts_with("---\nhabits:"));
    }

    #[test]
    fn a_stale_ui_write_does_not_drop_an_external_edit() {
        let d = temp("stale");
        let f = d.join("v").to_string_lossy().to_string();
        write_file(&f, "todo", "- [ ] a\n- [ ] phone\n").unwrap();
        let out = save_file(&f, "todo", "- [x] a\n", Some("- [ ] a\n")).unwrap();
        assert_eq!(out, "- [x] a\n- [ ] phone\n");
        assert_eq!(read_file(&f, "todo").unwrap(), out);
    }

    #[test]
    fn conflict_copies_are_recognised() {
        assert_eq!(conflict_of("Todo (PC's conflicted copy 2026-12-30).md"), Some("todo"));
        assert_eq!(conflict_of("Habit Log.sync-conflict-20261230-101010-ABC.md"), Some("log"));
        assert_eq!(conflict_of("Habits (Conflicted copy phone 202612301010).md"), Some("habits"));
        assert_eq!(conflict_of("Todo (copia in conflitto di PC).md"), Some("todo"));
        assert_eq!(conflict_of("Todo.md"), None);
        assert_eq!(conflict_of("Todolist conflict notes.md"), None);
        assert_eq!(conflict_of("Todo conflict.png"), None);
    }

    #[test]
    fn conflict_copies_are_folded_in_and_kept_as_backup() {
        let d = temp("heal");
        let f = d.join("v").to_string_lossy().to_string();
        write_file(&f, "todo", "# T\n- [ ] a\n").unwrap();
        let copy = d.join("v").join("Todo (x conflicted copy).md");
        std::fs::write(&copy, "# T\n- [ ] a\n- [ ] b\n").unwrap();
        assert!(!heal_conflicts(&f, &d.join("c")), "too fresh");
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(10);
        std::fs::File::options().write(true).open(&copy).unwrap().set_modified(old).unwrap();
        assert!(heal_conflicts(&f, &d.join("c")));
        assert_eq!(read_file(&f, "todo").unwrap(), "# T\n- [ ] a\n- [ ] b\n");
        assert!(!copy.exists());
        assert!(d.join("c/backups/conflicts/Todo (x conflicted copy).md").exists());
    }
}
