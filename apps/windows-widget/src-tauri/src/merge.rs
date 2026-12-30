//! Three-way, line-based merge for the tracker files. Kotlin mirror: `Merge.kt`.
//! Both are checked against `packages/core/test/fixtures/merge.json`.
//!
//! A generic diff3 would report a conflict on the most common case here (both devices
//! append a line at the end of the log). These files are lists, so parallel insertions
//! are simply both kept, and one identical insertion arriving through two channels
//! (link + Obsidian Sync) counts once.

use std::collections::HashMap;

/// Above this many cells the exact LCS is skipped for a greedy one.
const MAX_CELLS: usize = 9_000_000;

struct Edit {
    keep: Vec<bool>,
    /// lines inserted before base line `i` (the last slot is the end of the file)
    ins: Vec<Vec<String>>,
}

fn lines(s: &str) -> Vec<String> {
    s.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l).to_string()).collect()
}

/// What a line is about, ignoring its state: lets two edits of one task (or of one
/// habit field) be recognised as the same line. Empty when it can't be told.
fn key(line: &str) -> String {
    let t = line.trim_start();
    for mark in ["- [ ] ", "- [x] ", "- [X] "] {
        if let Some(rest) = t.strip_prefix(mark) {
            // a log line has no state to ignore: `- [x] 2026-12-30 habit`
            if rest.len() >= 10 && rest.as_bytes()[..4].iter().all(u8::is_ascii_digit) && rest.as_bytes()[4] == b'-' {
                return String::new();
            }
            let mut words = Vec::new();
            let mut skip = false;
            for w in rest.split_whitespace() {
                if skip {
                    skip = false;
                    continue;
                }
                match w {
                    "📅" | "✅" | "⏰" | "🆔" => skip = true,
                    "🔺" | "⏫" | "🔼" | "🔽" | "⏬" => {}
                    _ => words.push(w),
                }
            }
            return format!("task:{}", words.join(" "));
        }
    }
    if t.len() < line.len() && !t.starts_with('-') {
        if let Some((name, _)) = t.split_once(':') {
            if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                return format!("field:{name}");
            }
        }
    }
    String::new()
}

fn is_done(line: &str) -> bool {
    let t = line.trim_start();
    t.starts_with("- [x] ") || t.starts_with("- [X] ")
}

/// Pairs of matching indices (longest common subsequence).
fn lcs(a: &[String], b: &[String]) -> Vec<(usize, usize)> {
    let pre = a.iter().zip(b).take_while(|(x, y)| x == y).count();
    let suf = a[pre..].iter().rev().zip(b[pre..].iter().rev()).take_while(|(x, y)| x == y).count();
    let (ma, mb) = (&a[pre..a.len() - suf], &b[pre..b.len() - suf]);
    let mut out: Vec<(usize, usize)> = (0..pre).map(|i| (i, i)).collect();
    let (n, m) = (ma.len(), mb.len());
    if n * m <= MAX_CELLS {
        let w = m + 1;
        let mut t = vec![0u32; (n + 1) * w];
        for i in (0..n).rev() {
            for j in (0..m).rev() {
                t[i * w + j] = if ma[i] == mb[j] {
                    t[(i + 1) * w + j + 1] + 1
                } else {
                    t[(i + 1) * w + j].max(t[i * w + j + 1])
                };
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < n && j < m {
            if ma[i] == mb[j] {
                out.push((pre + i, pre + j));
                i += 1;
                j += 1;
            } else if t[(i + 1) * w + j] >= t[i * w + j + 1] {
                i += 1;
            } else {
                j += 1;
            }
        }
    } else {
        let mut at: HashMap<&str, Vec<usize>> = HashMap::new();
        for (j, l) in mb.iter().enumerate() {
            at.entry(l).or_default().push(j);
        }
        let mut next = 0;
        for (i, l) in ma.iter().enumerate() {
            if let Some(&j) = at.get(l.as_str()).and_then(|v| v.iter().find(|&&j| j >= next)) {
                out.push((pre + i, pre + j));
                next = j + 1;
            }
        }
    }
    out.extend((0..suf).map(|k| (a.len() - suf + k, b.len() - suf + k)));
    out
}

fn edits(base: &[String], x: &[String]) -> Edit {
    let mut e = Edit { keep: vec![false; base.len()], ins: vec![Vec::new(); base.len() + 1] };
    let (mut i, mut j) = (0, 0);
    let mut pairs = lcs(base, x);
    pairs.push((base.len(), x.len()));
    for (pi, pj) in pairs {
        // hunk: base[i..pi] was replaced by x[j..pj]. A rewritten line goes back to the
        // slot of the line it replaces, so both sides' edits of it meet in one slot.
        let mut slot = i;
        for l in &x[j..pj] {
            let k = key(l);
            if !k.is_empty() {
                if let Some(hit) = (slot..pi).find(|&b| key(&base[b]) == k) {
                    slot = hit;
                }
            }
            e.ins[slot].push(l.clone());
        }
        if pi < base.len() {
            e.keep[pi] = true;
        }
        i = pi + 1;
        j = pj + 1;
    }
    e
}

/// Group a line with the indented ones that belong to it (a task and its description,
/// a habit and its fields).
fn blocks(ls: &[String]) -> Vec<Vec<String>> {
    let mut out: Vec<Vec<String>> = Vec::new();
    for l in ls {
        let head = l.starts_with(|c: char| !c.is_whitespace()) || l.trim_start().starts_with('-');
        let follows = out.last().is_some_and(|b: &Vec<String>| {
            !head && !l.trim().is_empty() && b[0].trim_start().starts_with('-')
        });
        if follows {
            out.last_mut().unwrap().push(l.clone());
        } else {
            out.push(vec![l.clone()]);
        }
    }
    out
}

/// Both sides' insertions in one slot: everything from `a`, then what only `b` has.
fn union(a: &[String], b: &[String]) -> Vec<String> {
    if b.is_empty() || a == b {
        return a.to_vec();
    }
    let mut out = blocks(a);
    let mut free = vec![true; out.len()];
    let mut extra = Vec::new();
    for block in blocks(b) {
        if let Some(i) = (0..free.len()).find(|&i| free[i] && out[i] == block) {
            free[i] = false;
            continue;
        }
        let k = key(&block[0]);
        let twin = (0..free.len()).find(|&i| free[i] && !k.is_empty() && key(&out[i][0]) == k);
        match twin {
            // one task (or field) edited on both sides: done wins, then the incoming one
            Some(i) => {
                free[i] = false;
                if !is_done(&out[i][0]) || is_done(&block[0]) {
                    out[i] = block;
                }
            }
            None => extra.push(block),
        }
    }
    out.extend(extra);
    out.concat()
}

/// Merge `a` (this device) and `b` (the incoming copy) given their last common content.
/// Without a base the result is the union of the two.
pub fn merge3(base: Option<&str>, a: &str, b: &str) -> String {
    if a == b || base == Some(b) {
        return a.to_string();
    }
    if base == Some(a) {
        return b.to_string();
    }
    let (la, lb) = (lines(a), lines(b));
    let lbase = match base {
        Some(s) => lines(s),
        None => lcs(&la, &lb).into_iter().map(|(i, _)| la[i].clone()).collect(),
    };
    let (ea, eb) = (edits(&lbase, &la), edits(&lbase, &lb));
    let mut out: Vec<String> = Vec::with_capacity(la.len().max(lb.len()));
    for i in 0..=lbase.len() {
        out.extend(union(&ea.ins[i], &eb.ins[i]));
        if i < lbase.len() && ea.keep[i] && eb.keep[i] {
            out.push(lbase[i].clone());
        }
    }
    out.join(if a.contains("\r\n") { "\r\n" } else { "\n" })
}

/// Resolve git conflict markers left in a file. None when there are none.
pub fn heal_markers(content: &str) -> Option<String> {
    if !content.contains("<<<<<<< ") || !content.contains(">>>>>>> ") {
        return None;
    }
    let (mut out, mut ours, mut base, mut theirs) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut has_base = false;
    let mut part = 0; // 0 outside, 1 ours, 2 base, 3 theirs
    for l in lines(content) {
        match part {
            0 if l.starts_with("<<<<<<< ") => part = 1,
            1 if l.starts_with("||||||| ") => {
                part = 2;
                has_base = true;
            }
            1 | 2 if l == "=======" => part = 3,
            3 if l.starts_with(">>>>>>> ") => {
                let b = base.join("\n");
                let merged = merge3(has_base.then_some(b.as_str()), &ours.join("\n"), &theirs.join("\n"));
                out.extend(lines(&merged));
                ours.clear();
                base.clear();
                theirs.clear();
                has_base = false;
                part = 0;
            }
            0 => out.push(l),
            1 => ours.push(l),
            2 => base.push(l),
            _ => theirs.push(l),
        }
    }
    if part != 0 {
        return None; // not a complete conflict: leave the file alone
    }
    Some(out.join(if content.contains("\r\n") { "\r\n" } else { "\n" }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_fixtures() {
        let raw = include_str!("../../../../packages/core/test/fixtures/merge.json");
        let cases: Vec<serde_json::Value> = serde_json::from_str(raw).unwrap();
        for c in &cases {
            let s = |k: &str| c[k].as_str().unwrap();
            assert_eq!(merge3(c["base"].as_str(), s("a"), s("b")), s("out"), "{}", s("name"));
        }
    }

    #[test]
    fn merging_again_changes_nothing() {
        let raw = include_str!("../../../../packages/core/test/fixtures/merge.json");
        let cases: Vec<serde_json::Value> = serde_json::from_str(raw).unwrap();
        for c in &cases {
            let out = c["out"].as_str().unwrap();
            for side in ["a", "b"] {
                let s = c[side].as_str().unwrap();
                assert_eq!(merge3(Some(s), out, s), out);
                assert_eq!(merge3(Some(s), s, out), out);
            }
        }
    }

    #[test]
    fn git_markers() {
        let s = "# T\n<<<<<<< HEAD\n- [ ] a\n=======\n- [ ] b\n>>>>>>> origin\n- [ ] c\n";
        assert_eq!(heal_markers(s).unwrap(), "# T\n- [ ] a\n- [ ] b\n- [ ] c\n");
        assert!(heal_markers("# T\n- [ ] a\n").is_none());
        assert!(heal_markers("<<<<<<< x\nfoo\n>>>>>>> y in prose").is_none());
    }

    #[test]
    fn large_files_stay_fast() {
        let base: String = (0..20_000).map(|i| format!("- [x] 2026-01-01 h{i}\n")).collect();
        let a = format!("{base}- [x] 2026-01-02 a\n");
        let b = format!("{base}- [x] 2026-01-02 b\n");
        let t = std::time::Instant::now();
        assert!(merge3(Some(&base), &a, &b).ends_with("a\n- [x] 2026-01-02 b\n"));
        assert!(t.elapsed().as_millis() < 1500);
    }
}
