//! Direct PC <-> phone link on the local network: an edit lands on the other device in
//! well under a second, without waiting for the vault's own sync.
//!
//! There is nothing to set up: both sides derive their keys from a `link:` line in the
//! frontmatter of Habits.md, which reaches the other device the first time the vault syncs
//! (Obsidian Sync or whatever carries it). Whoever holds the vault already has the files,
//! so the key gives away nothing more. The PC writes the line if it is missing.
//!
//! A phone that doesn't have the vault gets the key once from the PC, by typing the code the PC
//! shows (`start_pairing`): that code only protects this one exchange.
//!
//! The phone listens and the PC dials out, so Windows needs no inbound firewall rule.
//! Every frame is AES-256-GCM.
//!
//! All merging happens here, on the PC. For each tracker file we keep the last content
//! both devices agreed on (`base`); the phone only ever replaces a file when it still
//! holds the content we based the merge on (compare-and-swap), so nothing is lost when
//! both sides are edited at once. Kotlin counterpart: `LinkService.kt`.

use std::collections::HashMap;
use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::merge::merge3;
use crate::vault;

pub const PORT: u16 = 47821;
const MAX_FRAME: usize = 16 * 1024 * 1024;
const PING_EVERY: Duration = Duration::from_secs(20);
const DEAD_AFTER: Duration = Duration::from_secs(50);
pub const KEYS: [&str; 3] = ["habits", "log", "todo"];

/* ------------------------------ pairing + status ------------------------------ */

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct LinkConfig {
    pub disabled: bool,
    /// where the phone was last seen
    pub last_ip: String,
    pub device: String,
    /// the key the saved bases belong to
    pub key: String,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkStatus {
    pub enabled: bool,
    /// "off" | "searching" | "connected"
    pub state: String,
    pub device: String,
    /// epoch ms of the last content exchanged
    pub last_sync: u64,
    /// the code to type on the phone, while a pairing is open
    pub code: String,
}

pub enum Event {
    /// a tracker file changed on this PC
    Local,
    /// switched off: drop the current session
    Restart,
    Remote(Msg),
    Closed,
}

/// Handle shared with the Tauri commands and the file watcher.
pub struct Link {
    dir: PathBuf,
    pub cfg: Mutex<LinkConfig>,
    pub status: Mutex<LinkStatus>,
    session: Mutex<Option<Sender<Event>>>,
    /// the code of the pairing that is open
    code: Mutex<Option<String>>,
}

impl Link {
    pub fn new(dir: PathBuf) -> Self {
        let cfg: LinkConfig = std::fs::read_to_string(dir.join("link.json"))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Link { dir, cfg: Mutex::new(cfg), status: Mutex::default(), session: Mutex::new(None), code: Mutex::new(None) }
    }

    fn save(&self) {
        let cfg = self.cfg.lock().unwrap().clone();
        let _ = std::fs::create_dir_all(&self.dir);
        if let Ok(s) = serde_json::to_string_pretty(&cfg) {
            let _ = std::fs::write(self.dir.join("link.json"), s);
        }
    }

    pub fn current(&self) -> LinkStatus {
        let cfg = self.cfg.lock().unwrap();
        let mut s = self.status.lock().unwrap().clone();
        s.enabled = !cfg.disabled;
        s.code = self.code.lock().unwrap().clone().unwrap_or_default();
        if s.device.is_empty() {
            s.device = cfg.device.clone();
        }
        if !s.enabled {
            s.state = "off".into();
        }
        s
    }

    pub fn set_enabled(&self, on: bool) {
        self.cfg.lock().unwrap().disabled = !on;
        self.save();
        self.nudge(Event::Restart);
    }

    /// The bases describe what two particular vaults agreed on: another key, another story.
    fn use_key(&self, key: &str) {
        {
            let mut cfg = self.cfg.lock().unwrap();
            if cfg.key == key {
                return;
            }
            *cfg = LinkConfig { disabled: cfg.disabled, key: key.into(), ..Default::default() };
        }
        self.save();
        self.forget_bases();
    }

    fn forget_bases(&self) {
        for k in KEYS {
            let _ = std::fs::remove_file(self.base_path(k));
        }
    }

    pub fn nudge(&self, e: Event) {
        if let Some(tx) = self.session.lock().unwrap().as_ref() {
            let _ = tx.send(e);
        }
    }

    fn base_path(&self, k: &str) -> PathBuf {
        self.dir.join("link").join(format!("base-{k}.md"))
    }

    fn base(&self, k: &str) -> Option<String> {
        std::fs::read_to_string(self.base_path(k)).ok()
    }

    fn set_base(&self, k: &str, content: &str) {
        let p = self.base_path(k);
        let _ = std::fs::create_dir_all(p.parent().unwrap());
        let _ = std::fs::write(p, content);
    }
}

/// The key in the frontmatter of Habits.md. Two PCs may both have added one before syncing:
/// everybody picks the same.
pub fn key_of(habits: &str) -> Option<String> {
    let mut lines = habits.lines();
    if lines.next()?.trim_end() != "---" {
        return None;
    }
    lines
        .take_while(|l| l.trim_end() != "---")
        .filter_map(|l| l.strip_prefix("link:"))
        .map(|v| v.trim().trim_matches('"').to_string())
        .filter(|v| v.len() >= 16)
        .min()
}

/// The vault's key, added to Habits.md if it has none. None while the file isn't readable.
fn vault_key(folder: &str) -> Option<String> {
    let _guard = vault::lock();
    let habits = vault::read_file(folder, "habits")?;
    if let Some(k) = key_of(&habits) {
        return Some(k);
    }
    // only a complete file: one still downloading must not be written back
    let nl = if habits.starts_with("---\r\n") { "\r\n" } else { "\n" };
    let rest = habits.strip_prefix("---")?.strip_prefix(nl)?;
    if !rest.lines().any(|l| l.trim_end() == "---") {
        return None;
    }
    let mut raw = [0u8; 16];
    getrandom::fill(&mut raw).ok()?;
    let key = hex(&raw);
    vault::write_file(folder, "habits", &format!("---{nl}link: {key}{nl}{rest}")).ok()?;
    Some(key)
}

/* ------------------------------ crypto + framing ------------------------------ */

fn derive(ikm: &[u8], salt: &[u8], info: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    Hkdf::<Sha256>::new(Some(salt), ikm).expand(info.as_bytes(), &mut out).expect("32 bytes");
    out
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn hash(s: &str) -> String {
    hex(&Sha256::digest(s.as_bytes()))
}

#[derive(Clone)]
pub struct Secret {
    key: [u8; 32],
    /// public name of the pairing, used for discovery
    pub id: String,
}

impl Secret {
    pub fn from_key(key: &str) -> Self {
        let key = derive(key.as_bytes(), b"xyz.log/link/1", "key");
        let id = hex(&derive(&key, b"xyz.log/link/1", "id")[..8]);
        Secret { key, id }
    }
}

/// How long a code is good for.
const PAIR_FOR: Duration = Duration::from_secs(300);
/// no 0/O nor 1/I: the code is read on one screen and typed on another
const CODE_CHARS: &[u8; 32] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LEN: usize = 8;

fn new_code() -> Option<String> {
    let mut raw = [0u8; CODE_LEN];
    getrandom::fill(&mut raw).ok()?;
    Some(raw.iter().map(|b| CODE_CHARS[(b % 32) as usize] as char).collect())
}

/// PBKDF2-HMAC-SHA256, one block. The code is short and its public name goes around the
/// network: each guess at it has to cost something.
fn stretch(code: &str, rounds: u32) -> [u8; 32] {
    let mac = <Hmac<Sha256> as Mac>::new_from_slice(code.as_bytes()).expect("any length");
    let run = |data: &[u8]| -> [u8; 32] { mac.clone().chain_update(data).finalize().into_bytes().into() };
    let mut u = run(b"xyz.log/pair/1\0\0\0\x01");
    let mut out = u;
    for _ in 1..rounds {
        u = run(&u);
        out.iter_mut().zip(u).for_each(|(o, x)| *o ^= x);
    }
    out
}

impl Secret {
    pub fn from_code(code: &str) -> Self {
        Self::from_key(&hex(&stretch(code, 200_000)))
    }
}

struct Cipher {
    aes: Aes256Gcm,
    n: u64,
}

impl Cipher {
    fn new(key: [u8; 32]) -> Self {
        Cipher { aes: Aes256Gcm::new_from_slice(&key).expect("32 bytes"), n: 0 }
    }
    fn nonce(&mut self) -> [u8; 12] {
        let mut out = [0u8; 12];
        out[4..].copy_from_slice(&self.n.to_be_bytes());
        self.n += 1;
        out
    }
}

pub struct Tx {
    sock: TcpStream,
    c: Cipher,
}

pub struct Rx {
    sock: TcpStream,
    c: Cipher,
}

fn bad(m: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, m)
}

impl Tx {
    pub fn send(&mut self, m: &Msg) -> io::Result<()> {
        let plain = serde_json::to_vec(m)?;
        let nonce = self.c.nonce();
        let ct = self.c.aes.encrypt(Nonce::from_slice(&nonce), plain.as_slice()).map_err(|_| bad("encrypt"))?;
        let mut buf = (ct.len() as u32).to_be_bytes().to_vec();
        buf.extend(ct);
        self.sock.write_all(&buf)
    }
}

impl Rx {
    pub fn recv(&mut self) -> io::Result<Msg> {
        let mut len = [0u8; 4];
        self.sock.read_exact(&mut len)?;
        let len = u32::from_be_bytes(len) as usize;
        if len > MAX_FRAME {
            return Err(bad("frame too large"));
        }
        let mut ct = vec![0u8; len];
        self.sock.read_exact(&mut ct)?;
        let nonce = self.c.nonce();
        let plain = self.c.aes.decrypt(Nonce::from_slice(&nonce), ct.as_slice()).map_err(|_| bad("wrong key"))?;
        serde_json::from_slice(&plain).map_err(|_| bad("bad message"))
    }
}

/// Exchange nonces and derive one key per direction. `pc` tells which side we are.
pub fn handshake(mut sock: TcpStream, s: &Secret, pc: bool) -> io::Result<(Tx, Rx)> {
    sock.set_nodelay(true)?;
    let mut mine = [0u8; 16];
    getrandom::fill(&mut mine).map_err(|_| bad("rng"))?;
    sock.write_all(&mine)?;
    let mut theirs = [0u8; 16];
    sock.read_exact(&mut theirs)?;
    let salt = if pc { [mine, theirs].concat() } else { [theirs, mine].concat() };
    let to_phone = derive(&s.key, &salt, "pc>phone");
    let to_pc = derive(&s.key, &salt, "phone>pc");
    let (out, inn) = if pc { (to_phone, to_pc) } else { (to_pc, to_phone) };
    Ok((Tx { sock: sock.try_clone()?, c: Cipher::new(out) }, Rx { sock, c: Cipher::new(inn) }))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub enum Msg {
    Hello { name: String, ver: u32 },
    /// the phone's current content of a file; `b` is the hash of the last put it applied,
    /// in case that content was edited again before our copy of the answer arrived
    File {
        k: String,
        c: String,
        #[serde(default)]
        b: String,
    },
    /// replace a file with `c`, but only if its content still hashes to `x`
    Put { k: String, c: String, x: String },
    /// the vault's key, to a phone that has typed the code. Answered by `Ok` with its hash
    Pair { key: String },
    /// a put was applied; `h` is the hash of the new content
    Ok { k: String, h: String },
    Ping,
    Pong,
}

/* ------------------------------ reconciliation ------------------------------ */

/// One connection's view of the phone.
pub struct Peer<'a> {
    link: &'a Link,
    folder: PathBuf,
    phone: HashMap<String, String>,
    /// a put waiting for its answer: no other merge of that file until it comes
    pending: HashMap<String, String>,
    /// the PC file changed while a put was pending
    dirty: HashMap<String, bool>,
    pub wrote_vault: bool,
    pub exchanged: bool,
}

impl<'a> Peer<'a> {
    pub fn new(link: &'a Link, folder: &Path) -> Self {
        Peer {
            link,
            folder: folder.to_path_buf(),
            phone: HashMap::new(),
            pending: HashMap::new(),
            dirty: HashMap::new(),
            wrote_vault: false,
            exchanged: false,
        }
    }

    pub fn on_msg(&mut self, m: Msg, tx: &mut Tx) -> io::Result<()> {
        match m {
            Msg::File { k, c, b } if KEYS.contains(&k.as_str()) => {
                // the phone had taken our last put (its answer is still on the way or got
                // lost): that is the common ground of this edit
                if let Some(put) = self.pending.remove(&k) {
                    if put == c || hash(&put) == b {
                        self.link.set_base(&k, &put);
                    }
                }
                self.dirty.remove(&k);
                self.phone.insert(k.clone(), c);
                self.reconcile(&k, tx)
            }
            Msg::Ok { k, h } => {
                if let Some(c) = self.pending.remove(&k) {
                    if hash(&c) == h {
                        self.link.set_base(&k, &c);
                        self.phone.insert(k.clone(), c);
                        self.exchanged = true;
                    }
                }
                if self.dirty.remove(&k).is_some() {
                    self.reconcile(&k, tx)?;
                }
                Ok(())
            }
            Msg::Ping => tx.send(&Msg::Pong),
            _ => Ok(()),
        }
    }

    pub fn on_local(&mut self, tx: &mut Tx) -> io::Result<()> {
        for k in KEYS {
            self.reconcile(k, tx)?;
        }
        Ok(())
    }

    fn reconcile(&mut self, k: &str, tx: &mut Tx) -> io::Result<()> {
        if self.pending.contains_key(k) {
            self.dirty.insert(k.to_string(), true);
            return Ok(());
        }
        let Some(phone) = self.phone.get(k).cloned() else { return Ok(()) };
        let folder = self.folder.to_string_lossy().to_string();
        let merged = {
            let _guard = vault::lock();
            // no data folder (unmounted, moved): nothing to compare with
            if !self.folder.is_dir() {
                return Ok(());
            }
            let disk = vault::read_file(&folder, k).unwrap_or_default();
            // an empty file is a file still being downloaded or created, never an edit
            let merged = if phone.trim().is_empty() {
                disk.clone()
            } else if disk.trim().is_empty() {
                phone.clone()
            } else {
                merge3(self.link.base(k).as_deref(), &disk, &phone)
            };
            if merged != disk {
                vault::backup(&self.link.dir, k, &disk);
                vault::write_file(&folder, k, &merged)?;
                self.wrote_vault = true;
                self.exchanged = true;
            }
            merged
        };
        if merged == phone {
            self.link.set_base(k, &merged);
            return Ok(());
        }
        tx.send(&Msg::Put { k: k.into(), c: merged.clone(), x: hash(&phone) })?;
        self.pending.insert(k.into(), merged);
        Ok(())
    }
}

/// Serve one connection until it drops. `on_change` gets (vault written, status changed).
pub fn session(
    link: &Link,
    folder: &Path,
    mut tx: Tx,
    mut rx: Rx,
    events: (Sender<Event>, Receiver<Event>),
    on_change: &dyn Fn(bool),
) -> io::Result<()> {
    let (etx, erx) = events;
    // the first frame proves the phone knows the key
    let name = match rx.recv()? {
        Msg::Hello { name, .. } => name,
        _ => return Err(bad("no hello")),
    };
    tx.send(&Msg::Hello { name: "PC".into(), ver: 1 })?;
    let before = std::mem::replace(&mut link.cfg.lock().unwrap().device, name.clone());
    if !before.is_empty() && before != name {
        // the bases say what another phone had: what this one lacks was not deleted here
        link.forget_bases();
    }
    {
        let mut s = link.status.lock().unwrap();
        s.state = "connected".into();
        s.device = name;
    }
    link.save();
    on_change(false);

    rx.sock.set_read_timeout(None)?;
    let closer = rx.sock.try_clone()?;
    let reader = std::thread::spawn(move || {
        while let Ok(m) = rx.recv() {
            if etx.send(Event::Remote(m)).is_err() {
                return;
            }
        }
        let _ = etx.send(Event::Closed);
    });

    let mut peer = Peer::new(link, folder);
    let mut last_seen = Instant::now();
    let mut last_ping = Instant::now();
    let result = loop {
        let r = match erx.recv_timeout(Duration::from_secs(5)) {
            Ok(Event::Remote(m)) => {
                last_seen = Instant::now();
                peer.on_msg(m, &mut tx)
            }
            Ok(Event::Local) => peer.on_local(&mut tx),
            Ok(Event::Restart) | Ok(Event::Closed) | Err(RecvTimeoutError::Disconnected) => break Ok(()),
            Err(RecvTimeoutError::Timeout) => Ok(()),
        };
        if let Err(e) = r {
            break Err(e);
        }
        if peer.wrote_vault || peer.exchanged {
            link.status.lock().unwrap().last_sync = now_ms();
            on_change(std::mem::take(&mut peer.wrote_vault));
            peer.exchanged = false;
        }
        if last_seen.elapsed() > DEAD_AFTER {
            break Ok(());
        }
        if last_ping.elapsed() > PING_EVERY {
            last_ping = Instant::now();
            if let Err(e) = tx.send(&Msg::Ping) {
                break Err(e);
            }
        }
    };
    let _ = closer.shutdown(std::net::Shutdown::Both);
    let _ = reader.join();
    result
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/* ------------------------------ finding the phone ------------------------------ */

/// Ask every local network who holds this pairing. The answer comes back to the port we
/// asked from, which Windows lets through without an inbound rule.
fn discover(id: &str) -> Option<SocketAddr> {
    let ask = format!("xyzlog? {id}");
    let want = format!("xyzlog! {id}");
    let mut socks = Vec::new();
    for iface in if_addrs::get_if_addrs().unwrap_or_default() {
        let if_addrs::IfAddr::V4(v4) = &iface.addr else { continue };
        if v4.ip.is_loopback() || v4.ip.is_link_local() {
            continue;
        }
        let Ok(s) = UdpSocket::bind((v4.ip, 0)) else { continue };
        let _ = s.set_broadcast(true);
        let _ = s.set_read_timeout(Some(Duration::from_millis(250)));
        let bcast = v4.broadcast.unwrap_or(Ipv4Addr::BROADCAST);
        let _ = s.send_to(ask.as_bytes(), (bcast, PORT));
        socks.push(s);
    }
    let until = Instant::now() + Duration::from_millis(900);
    let mut buf = [0u8; 128];
    while Instant::now() < until && !socks.is_empty() {
        for s in &socks {
            if let Ok((n, from)) = s.recv_from(&mut buf) {
                if &buf[..n] == want.as_bytes() {
                    return Some(SocketAddr::new(from.ip(), PORT));
                }
            }
        }
    }
    None
}

fn dial(link: &Link, s: &Secret) -> Option<(IpAddr, Tx, Rx)> {
    let last = link.cfg.lock().unwrap().last_ip.clone();
    let known = last.parse::<IpAddr>().ok().map(|ip| SocketAddr::new(ip, PORT));
    let try_one = |addr: SocketAddr| -> Option<(IpAddr, Tx, Rx)> {
        let sock = TcpStream::connect_timeout(&addr, Duration::from_millis(1200)).ok()?;
        sock.set_read_timeout(Some(Duration::from_secs(4))).ok()?;
        sock.set_write_timeout(Some(Duration::from_secs(8))).ok()?;
        let (tx, rx) = handshake(sock, s, true).ok()?;
        Some((addr.ip(), tx, rx))
    };
    known.and_then(try_one).or_else(|| discover(&s.id).and_then(try_one))
}

/// Give the key to the phone on the other end, which has proven to know the code.
fn hand_key(link: &Link, key: &str, mut tx: Tx, mut rx: Rx) -> io::Result<String> {
    let Msg::Hello { name, .. } = rx.recv()? else { return Err(bad("no hello")) };
    // What the bases say was agreed with a phone as it was. This one may start from nothing,
    // and against them everything it doesn't have would look deleted: start over, so that the
    // two are united. The phone linked now does the same.
    link.forget_bases();
    link.nudge(Event::Restart);
    tx.send(&Msg::Pair { key: key.into() })?;
    match rx.recv()? {
        Msg::Ok { h, .. } if h == hash(key) => {
            // the phone linked until now may have agreed on something meanwhile
            link.forget_bases();
            Ok(name)
        }
        _ => Err(bad("key not taken")),
    }
}

/// Open a pairing: the code to type on the phone, good until it is used, for five minutes.
pub fn start_pairing(link: &Arc<Link>, folder: String, on_change: impl Fn() + Send + 'static) -> Option<String> {
    let key = vault_key(&folder)?;
    let code = new_code()?;
    *link.code.lock().unwrap() = Some(code.clone());
    if link.cfg.lock().unwrap().disabled {
        link.set_enabled(true);
    }
    let (link, mine) = (link.clone(), code.clone());
    std::thread::spawn(move || {
        let secret = Secret::from_code(&mine);
        let open = || link.code.lock().unwrap().as_deref() == Some(&mine);
        let until = Instant::now() + PAIR_FOR;
        while open() && Instant::now() < until {
            if let Some((ip, tx, rx)) = dial(&link, &secret) {
                if let Ok(name) = hand_key(&link, &key, tx, rx) {
                    let mut cfg = link.cfg.lock().unwrap();
                    cfg.last_ip = ip.to_string();
                    cfg.device = name;
                    break;
                }
            }
            std::thread::sleep(Duration::from_millis(700));
        }
        if open() {
            *link.code.lock().unwrap() = None;
            on_change();
        }
    });
    Some(code)
}

pub fn stop_pairing(link: &Link) {
    *link.code.lock().unwrap() = None;
}

/// Background loop: keep a session with the phone whenever it can be reached.
pub fn run(link: Arc<Link>, folder: impl Fn() -> String, on_change: impl Fn(bool)) {
    loop {
        let dir = folder();
        let off = link.cfg.lock().unwrap().disabled || dir.trim().is_empty();
        let Some(key) = (!off).then(|| vault_key(&dir)).flatten() else {
            std::thread::sleep(Duration::from_millis(1500));
            continue;
        };
        link.use_key(&key);
        {
            let mut s = link.status.lock().unwrap();
            if s.state != "searching" {
                s.state = "searching".into();
                drop(s);
                on_change(false);
            }
        }
        if let Some((ip, tx, rx)) = dial(&link, &Secret::from_key(&key)) {
            let (etx, erx) = channel();
            *link.session.lock().unwrap() = Some(etx.clone());
            link.cfg.lock().unwrap().last_ip = ip.to_string();
            let _ = session(&link, Path::new(&dir), tx, rx, (etx, erx), &on_change);
            *link.session.lock().unwrap() = None;
        }
        std::thread::sleep(Duration::from_millis(1200));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    struct Phone {
        files: Arc<Mutex<HashMap<String, String>>>,
        tx: Arc<Mutex<Tx>>,
    }

    impl Phone {
        fn edit(&self, k: &str, c: &str) {
            self.files.lock().unwrap().insert(k.into(), c.into());
            self.tx.lock().unwrap().send(&Msg::File { k: k.into(), c: c.into(), b: String::new() }).unwrap();
        }
        fn get(&self, k: &str) -> String {
            self.files.lock().unwrap()[k].clone()
        }
    }

    /// A PC session and a minimal phone talking over loopback.
    fn start(name: &str, pc: &str, phone: &str) -> (PathBuf, Arc<Link>, Phone) {
        let root = std::env::temp_dir().join(format!("xyzlog-link-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let dir = root.join("vault");
        std::fs::create_dir_all(&dir).unwrap();
        for k in KEYS {
            vault::write_file(&dir.to_string_lossy(), k, pc).unwrap();
        }
        let link = Arc::new(Link::new(root.join("cfg")));
        let secret = Secret::from_key("0123456789abcdef");
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let (link2, dir2, s2) = (link.clone(), dir.clone(), secret.clone());
        std::thread::spawn(move || {
            let (tx, rx) = handshake(TcpStream::connect(addr).unwrap(), &s2, true).unwrap();
            let (etx, erx) = channel();
            *link2.session.lock().unwrap() = Some(etx.clone());
            let _ = session(&link2, &dir2, tx, rx, (etx, erx), &|_| {});
        });
        let (mut tx, mut rx) = handshake(l.accept().unwrap().0, &secret, false).unwrap();
        tx.send(&Msg::Hello { name: "test".into(), ver: 1 }).unwrap();
        assert!(matches!(rx.recv().unwrap(), Msg::Hello { .. }));
        let files: Arc<Mutex<HashMap<String, String>>> =
            Arc::new(Mutex::new(KEYS.iter().map(|k| (k.to_string(), phone.to_string())).collect()));
        let tx = Arc::new(Mutex::new(tx));
        let (f2, t2) = (files.clone(), tx.clone());
        std::thread::spawn(move || {
            while let Ok(m) = rx.recv() {
                if let Msg::Put { k, c, x } = m {
                    let mut f = f2.lock().unwrap();
                    let answer = if hash(&f[&k]) == x || f[&k] == c {
                        f.insert(k.clone(), c.clone());
                        Msg::Ok { k, h: hash(&c) }
                    } else {
                        Msg::File { c: f[&k].clone(), k, b: String::new() }
                    };
                    t2.lock().unwrap().send(&answer).unwrap();
                }
            }
        });
        let p = Phone { files, tx };
        for k in KEYS {
            p.edit(k, phone);
        }
        (dir, link, p)
    }

    fn until(what: &str, f: impl Fn() -> bool) {
        let t = Instant::now();
        while !f() {
            assert!(t.elapsed() < Duration::from_secs(5), "timed out: {what}");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    fn pc(dir: &Path, k: &str) -> String {
        vault::read_file(&dir.to_string_lossy(), k).unwrap_or_default()
    }
    fn pc_write(dir: &Path, link: &Link, k: &str, c: &str) {
        vault::write_file(&dir.to_string_lossy(), k, c).unwrap();
        link.nudge(Event::Local);
    }

    #[test]
    fn edits_travel_both_ways() {
        let (dir, link, p) = start("both", "# H\n", "# H\n");
        until("base", || link.base("log").is_some());
        p.edit("log", "# H\n- [x] 2026-12-30 a\n");
        until("phone -> pc", || pc(&dir, "log") == "# H\n- [x] 2026-12-30 a\n");
        pc_write(&dir, &link, "log", "# H\n- [x] 2026-12-30 a\n- [x] 2026-12-30 b\n");
        until("pc -> phone", || p.get("log") == "# H\n- [x] 2026-12-30 a\n- [x] 2026-12-30 b\n");
        // a removal must travel too, and not come back
        pc_write(&dir, &link, "log", "# H\n- [x] 2026-12-30 b\n");
        until("removal", || p.get("log") == "# H\n- [x] 2026-12-30 b\n");
        std::thread::sleep(Duration::from_millis(50));
        assert_eq!(pc(&dir, "log"), "# H\n- [x] 2026-12-30 b\n");
    }

    #[test]
    fn parallel_bursts_converge_without_losses() {
        let (dir, link, p) = start("burst", "# H\n", "# H\n");
        until("base", || link.base("log").is_some());
        let d2 = dir.clone();
        let l2 = link.clone();
        let t = std::thread::spawn(move || {
            for i in 0..40 {
                {
                    let _g = vault::lock();
                    let cur = pc(&d2, "log");
                    vault::write_file(&d2.to_string_lossy(), "log", &format!("{cur}- [x] 2026-12-30 pc{i}\n")).unwrap();
                }
                l2.nudge(Event::Local);
                std::thread::sleep(Duration::from_millis(3));
            }
        });
        for i in 0..40 {
            let c = {
                let mut f = p.files.lock().unwrap();
                let c = format!("{}- [x] 2026-12-30 ph{i}\n", f["log"]);
                f.insert("log".into(), c.clone());
                c
            };
            p.tx.lock().unwrap().send(&Msg::File { k: "log".into(), c, b: String::new() }).unwrap();
            std::thread::sleep(Duration::from_millis(4));
        }
        t.join().unwrap();
        until("converge", || pc(&dir, "log") == p.get("log") && pc(&dir, "log").lines().count() == 81);
        for i in 0..40 {
            for side in ["pc", "ph"] {
                assert_eq!(p.get("log").matches(&format!(" {side}{i}\n")).count(), 1);
            }
        }
    }

    #[test]
    fn first_pairing_unites_and_empty_never_wins() {
        let (dir, _link, p) = start("first", "# T\n- [ ] pc\n", "# T\n- [ ] phone\n");
        let both = "# T\n- [ ] pc\n- [ ] phone\n";
        until("union", || pc(&dir, "todo") == both && p.get("todo") == both);
        p.edit("todo", "");
        until("restored", || p.get("todo") == both);
        assert_eq!(pc(&dir, "todo"), both);
    }

    #[test]
    fn an_edit_racing_the_answer_is_not_undone() {
        // the phone takes a put that adds a line, then removes that line before its answer
        let root = std::env::temp_dir().join(format!("xyzlog-link-race-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let dir = root.join("v");
        std::fs::create_dir_all(&dir).unwrap();
        let link = Link::new(root.join("cfg"));
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let s = Secret::from_key("0123456789abcdef");
        let c = TcpStream::connect(l.local_addr().unwrap()).unwrap();
        let s2 = s.clone();
        let t = std::thread::spawn(move || handshake(c, &s2, true).unwrap());
        let _phone = handshake(l.accept().unwrap().0, &s, false).unwrap();
        let (mut tx, _rx) = t.join().unwrap();
        let mut peer = Peer::new(&link, &dir);
        link.set_base("log", "# H\n");
        let put = "# H\n- [x] 2026-12-30 a\n";
        vault::write_file(&dir.to_string_lossy(), "log", put).unwrap();
        let file = |c: &str, b: String| Msg::File { k: "log".into(), c: c.into(), b };
        peer.on_msg(file("# H\n", String::new()), &mut tx).unwrap();
        assert!(peer.pending.contains_key("log"));
        peer.on_msg(file("# H\n", hash(put)), &mut tx).unwrap();
        assert_eq!(pc(&dir, "log"), "# H\n");
        peer.on_msg(Msg::Ok { k: "log".into(), h: hash(put) }, &mut tx).unwrap();
        assert_eq!(pc(&dir, "log"), "# H\n");
        assert_eq!(link.base("log").unwrap(), "# H\n");
    }

    #[test]
    fn a_wrong_code_gets_nothing() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let t = std::thread::spawn(move || {
            handshake(TcpStream::connect(addr).unwrap(), &Secret::from_key("0123456789abcdef"), true).unwrap().1.recv()
        });
        let (mut tx, _rx) = handshake(l.accept().unwrap().0, &Secret::from_key("0123456789abcdee"), false).unwrap();
        tx.send(&Msg::Hello { name: "x".into(), ver: 1 }).unwrap();
        assert!(t.join().unwrap().is_err());
    }

    #[test]
    fn a_code_hands_over_the_key_and_forgets_the_bases() {
        // the same as every other PBKDF2-HMAC-SHA256 (and as the phone's, see WireTest.kt)
        assert_eq!(hex(&stretch("2345ABCD", 1000)), "21e816494816176591bc5954b281dc50b123e7b37913049aa6745e1b15e9bcd1");
        let code = new_code().unwrap();
        assert!(code.len() == CODE_LEN && code.bytes().all(|b| CODE_CHARS.contains(&b)));
        let link = Link::new(std::env::temp_dir().join(format!("xyzlog-link-pair-{}", std::process::id())));
        link.set_base("todo", "- [ ] a\n");
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap();
        let t = std::thread::spawn(move || {
            let s = Secret::from_code("2345ABCD");
            let (mut tx, mut rx) = handshake(l.accept().unwrap().0, &s, false).unwrap();
            tx.send(&Msg::Hello { name: "test".into(), ver: 1 }).unwrap();
            let Msg::Pair { key } = rx.recv().unwrap() else { panic!("no key") };
            tx.send(&Msg::Ok { k: "pair".into(), h: hash(&key) }).unwrap();
            key
        });
        let (tx, rx) = handshake(TcpStream::connect(addr).unwrap(), &Secret::from_code("2345ABCD"), true).unwrap();
        assert_eq!(hand_key(&link, "0123456789abcdef", tx, rx).unwrap(), "test");
        assert_eq!(t.join().unwrap(), "0123456789abcdef");
        assert!(link.base("todo").is_none());
    }

    /// By hand, with a phone or an emulator: `XYZLOG_TRY=<folder> cargo test try_a_phone -- --ignored`
    /// after `adb forward tcp:47821 tcp:47821`. In the folder: `code.txt` is the code to type,
    /// `v` the data, and a file called `stop` ends it.
    #[test]
    #[ignore]
    fn try_a_phone() {
        let root = PathBuf::from(std::env::var("XYZLOG_TRY").unwrap());
        let dir = root.join("v").to_string_lossy().to_string();
        let link = Arc::new(Link::new(root.join("cfg")));
        link.cfg.lock().unwrap().last_ip = "127.0.0.1".into();
        link.use_key(&vault_key(&dir).unwrap());
        link.cfg.lock().unwrap().last_ip = "127.0.0.1".into();
        std::fs::write(root.join("code.txt"), start_pairing(&link, dir.clone(), || {}).unwrap()).unwrap();
        let l2 = link.clone();
        std::thread::spawn(move || run(l2, move || dir.clone(), |_| {}));
        let t = Instant::now();
        while !root.join("stop").exists() && t.elapsed() < Duration::from_secs(900) {
            link.nudge(Event::Local);
            let _ = std::fs::write(root.join("status.txt"), format!("{:?}", link.current()));
            std::thread::sleep(Duration::from_millis(500));
        }
    }

    #[test]
    fn the_key_lives_in_the_vault() {
        let dir = std::env::temp_dir().join(format!("xyzlog-link-key-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let d = dir.to_string_lossy().to_string();
        assert_eq!(vault_key(&d), None);
        // half a file is left alone
        vault::write_file(&d, "habits", "---\nhabits:\n").unwrap();
        assert_eq!(vault_key(&d), None);
        let full = "---\nhabits:\n  - id: a\n    name: a\n---\n\n# Habits\n";
        vault::write_file(&d, "habits", full).unwrap();
        let k = vault_key(&d).unwrap();
        assert_eq!(vault_key(&d).unwrap(), k);
        let now = vault::read_file(&d, "habits").unwrap();
        assert_eq!(now.replacen(&format!("link: {k}\n"), "", 1), full);
        // two PCs added one each: same choice everywhere, whatever the order
        let two = |a: &str, b: &str| format!("---\nlink: {a}\nlink: {b}\nhabits:\n---\n");
        let (a, b) = ("1".repeat(32), "2".repeat(32));
        assert_eq!(key_of(&two(&a, &b)), key_of(&two(&b, &a)));
    }
}
