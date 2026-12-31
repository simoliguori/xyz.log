# Shared data format

All data lives in **three markdown files** inside a vault folder (default: `xyz.log/`).
Both the Obsidian plugin and the other clients read and write these files; a synced folder
(Obsidian Sync or otherwise) keeps PC and phone aligned. No database: markdown is the only
source of truth.

## 1. `Habits.md` — habit definitions

Habits are defined in the YAML frontmatter:

```markdown
---
habits:
  - id: meditation
    name: Meditation
    icon: lucide-flower
  - id: reading
    name: Reading
    emoji: "📖"
    cadence: 2
  - id: english
    name: English course
    start: 2026-09-01
    duration: 90
categories:
  - icon: lucide-flower
    name: Wellbeing
---

# Habits

The body is free text (notes, motivations, …).
```

Rules:
- `id`: unique slug, `a-z0-9-` only, used in the log. **Don't change it** after you start
  tracking (history would detach). Created from the name when you add a habit from the UI.
- `name`: display name.
- `emoji`: optional.
- `icon`: optional [lucide](https://lucide.dev) icon name (e.g. `lucide-book`) or an
  Iconize icon. If present it **wins over the emoji**. Habits sharing the same icon are
  grouped into a **category**.
- `cadence`: integer ≥ 1 (default `1`). How often the habit must be done for the streak to
  continue (e.g. `2` = every other day).
- `goal`: integer ≥ 1 (default `1`). Completions needed in a day for it to count as done.
- `countable`: `true`/`false` (default `false`). Habits logged multiple times a day.
- `start` + `duration`: fixed-term habits. `start` is an ISO date, `duration` is days
  (`0` = open-ended).
- `reminders`: optional inline list of daily reminder times, `["HH:mm", …]` (e.g.
  `reminders: ["09:00", "21:00"]`). The always-on clients (Windows widget, Android app)
  fire one notification per time, every day. Empty/absent = no reminder. They don't change the
  `goal`.
- Frontmatter order is the display order.

Example of a habit taken twice a day with reminders:

```yaml
- id: vitamins
  name: Vitamins
  icon: lucide-pill
  goal: 2
  reminders: ["09:00", "21:00"]
```

### `categories:` (optional)

A parallel list giving a **name** to a group of habits that share an icon:

- `icon`: the shared icon.
- `name`: label shown above the group (editable by clicking it in the UI).
- The icon is what ties a habit to its category, so two categories never share one. A named
  category exists even while no habit is in it.

### `badhabits:` (optional)

A parallel list of **negative habits** — things you want to *cut down* (cigarettes,
coffee). Same fields as a habit, plus:

```yaml
badhabits:
  - id: cigarettes
    name: Cigarettes
    icon: lucide-cigarette
    limit: 5          # optional soft daily cap (0/absent = just count)
  - id: coffee
    name: Coffee
```

- Each occurrence is logged (see below) with a **timestamp**, so clients can show a
  live **"time since last"** counter and **today's count**.
- `limit`: optional. When today's count reaches it, clients flag the habit (red).
- Bad habits never appear in the normal habit list; they have their own surfaces
  (the desktop *bad-habits strip* and the Android *bad-habits widget*).

### `link:` (optional, written by the apps)

```yaml
link: 0123456789abcdef0123456789abcdef
```

The key of the direct PC <-> phone channel (see *Concurrency and sync*). The first app that
finds no key adds it; the vault's sync takes it to the other device. If a merge ever leaves
two, the smallest wins. Delete the line to get a new key; don't publish the file with it.

A phone without the vault gets the key once over Wi-Fi, protected by the code the PC shows
(8 characters, 5 minutes, PBKDF2-HMAC-SHA256). Without a vault the three files are in the
app's own folder and only this channel carries them; attachments stay where they are.

### Shared settings (optional, written by the apps)

```yaml
dayEnd: "04:00"
todoSort: date
overdue: last
overdueNewest: true
dateFormat: dmy
lang: en
```

What has to be the same on every device. Whoever changes one writes it here, and the others take
it from here as soon as the file reaches them. A key that is missing was never changed: each
client uses its default. Everything about how a screen looks stays on that device.

- `dayEnd`: `HH:mm` after midnight, when the day of habits and bad habits ends (default `00:00`).
- `todoSort`: `date` (grouped, default), `due-asc`, `due-desc`, `priority`, `added-desc` or
  `added-asc`; the plugin always groups by date.
- `overdue`: overdue tasks `top` (above everything), `today` (with today's) or `last` (after
  today's and the coming ones, default).
- `overdueNewest`: among the overdue ones, the latest first (default `true`).
- `dateFormat`: `dmy` (default), `mdy` or `iso`.
- `lang`: `en` (default) or `it`; the plugin has its own.

## 2. `Habit Log.md` — history

One line per completion, strict format:

```markdown
# Habit history

- [x] 2026-07-01 meditation
- [x] 2026-07-01 reading
- [x] 2026-07-02 meditation
```

Rules:
- Line format: `- [x] YYYY-MM-DD <habit-id>`.
- Checking a habit = adding the line; unchecking = removing it. Countable habits add one
  line per completion (so a day with `goal: 2` done twice has two lines).
- Lines that don't match the format are ignored (free notes are fine).
- Streaks and heatmaps are **derived** from these lines, never stored.

## 3. `Todo.md` — tasks (with sub-folders and descriptions)

Tasks use the **Tasks** plugin emoji syntax, organized into sub-folders via headings, with
optional descriptions.

```markdown
# Todo

## Inbox

- [ ] Buy the gift 📅 2026-07-05 ⏫
- [ ] Call the dentist ⏫

## ideas

### live visual

- [ ] lidar video idea
	description on indented lines
	with an [embedded link](https://example.com)

## shopping

- [x] Pay the bill 📅 2026-07-01 ✅ 2026-07-01
```

Structure:
- `## List` → **first-level sub-folder** (e.g. `Inbox`, `ideas`).
- `### Section` → **second-level sub-folder** inside the current list.
- `- [ ]` / `- [x]` → a task.
- **Indented, non-task lines** right under a task → its **description** (joined). It may
  contain markdown links `[text](url)` and bare URLs, which are rendered clickable.
- **Indented `- [ ]` lines** under a task → its **subtasks**, at any depth (one tab per level).
  Ticking a task ticks the open ones under it.

### Tasks exported from a note

In Obsidian, **Export tasks into xyz.log** (command palette, or the button that shows up
while hovering a task list in a note) copies the note's open tasks into a section of their
own, whose `##` heading is a link to the note:

```markdown
## [[Projects/Launch plan|Launch plan]]

- [ ] Write the brief 📅 2026-11-02
	context from the note
- [ ] Book the venue
```

- Heading: `## [[path/to/Note]]` or `## [[path/to/Note|Title]]` (vault path, no `.md`). The
  list takes the note's title (alias, or the file name).
- Every client shows these sections **above all the date groups** (latest export first,
  note order inside), with a button that opens the note in Obsidian.
- Only open tasks are copied, flattened to the top level, each with its description (the
  lines indented deeper right below it). Fenced code blocks are skipped.
- Exporting again adds only the tasks whose text isn't in the section yet, so nothing is
  duplicated. The note itself is not modified.

Task fields (all optional, any order after the text):

| Field | Syntax | Notes |
|---|---|---|
| Due date | `📅 YYYY-MM-DD` | |
| Time | `⏰ HH:mm` | event time; with a due date it schedules a reminder notification |
| Pinned | `📌` or `📌N` | shown in a group of its own above all others; `N` is its place there, written when they are put in order by hand |
| Priority | `🔺` highest, `⏫` high, `🔽` low, `⏬` lowest | absent = none; Obsidian Tasks' `🔼` (medium) reads as none |
| Done | `✅ YYYY-MM-DD` | added automatically when checked |
| Tag | `#tag` | shown inline |

Grouping by date puts **pinned tasks first**, then the ones for **today and later, then the
overdue ones** (the latest first), with undated tasks last. Every app can put the overdue ones
on top instead, or mix them with the others.

Rules:
- Completing = `- [ ]` → `- [x]` + ` ✅ <today>` appended.
- New tasks are appended at the end of the file.
- Non-task lines (headings, descriptions) are preserved as-is.
- The `todos` block groups by due date; the `folders` block groups by list → section.

## Concurrency and sync

- Both clients write with **minimal line-based edits** (add/remove/replace a single line)
  to reduce Obsidian Sync conflicts.
- Independent line-based formats make merges almost always painless.
- The Windows and Android apps save with a **three-way merge**: if the file changed since the
  app read it, both changes are kept (`packages/core/test/fixtures/merge.json` holds the
  cases that both implementations must pass).
- An empty or missing file never replaces a good one.

**Instant sync.** While the PC app runs and both devices are on the same Wi-Fi, they also
exchange changes directly (encrypted, port 47821, the PC dials the phone). There is nothing
to set up, and the files stay the only source of truth: away from home, or with the PC off,
changes travel with the vault's own sync, as before.

What to expect from each vault sync:

| Sync | On the phone | Conflicts |
|---|---|---|
| Obsidian Sync | only while Obsidian is **open in the foreground** (Android freezes it otherwise) | merged by Obsidian |
| git (Obsidian Git) | at each pull/commit | conflict markers are resolved by the apps, keeping both sides |
| Dropbox and similar | when its client or plugin runs | `conflicted copy` files are folded in by the apps |
| Syncthing | in the background, within seconds | `.sync-conflict-` files are folded in by the apps |

> Keep parsing logic in sync across all parsers and this spec. The canonical
> implementation is **`packages/core`** (TypeScript), reused by the Windows widget; the
> Obsidian plugin has its own copy and the Android app mirrors it in Kotlin
> (`MarkdownParser.kt`). All three now cover `icon`/`cadence`/`goal`/`countable`/`start`/
> `duration`/`reminders`, categories, Todo sub-folders/descriptions, the `⏰` time and the
> `## [[Note]]` sections of exported tasks.
