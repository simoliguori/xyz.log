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
  fire one notification per time, every day. Empty/absent = no reminder.
- Frontmatter order is the display order.

Example of a habit taken twice a day with reminders:

```yaml
- id: lamictal
  name: Lamictal
  icon: lucide-pill
  goal: 2
  reminders: ["09:00", "21:00"]
```

### `categories:` (optional)

A parallel list giving a **name** to a group of habits that share an icon:

- `icon`: the shared icon.
- `name`: label shown above the group (editable by clicking it in the UI).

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
- `limit`: optional. When today's count exceeds it, clients flag the habit (red).
- Bad habits never appear in the normal habit list; they have their own surfaces
  (the desktop *bad-habits strip* and the Android *bad-habits widget*).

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
- [ ] Call the dentist 🔼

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
| Priority | `🔺` highest, `⏫` high, `🔼` medium, `🔽` low, `⏬` lowest | absent = normal |
| Done | `✅ YYYY-MM-DD` | added automatically when checked |
| Tag | `#tag` | shown inline |

Grouping by date puts events with a **future (or today's) date above overdue/missed
ones**, with undated tasks last.

Rules:
- Completing = `- [ ]` → `- [x]` + ` ✅ <today>` appended.
- New tasks are appended at the end of the file.
- Non-task lines (headings, descriptions) are preserved as-is.
- The `todos` block groups by due date; the `folders` block groups by list → section.

## Concurrency and sync

- Both clients write with **minimal line-based edits** (add/remove/replace a single line)
  to reduce Obsidian Sync conflicts.
- Independent line-based formats make merges almost always painless.

> Keep parsing logic in sync across all parsers and this spec. The canonical
> implementation is **`packages/core`** (TypeScript), reused by the Windows widget; the
> Obsidian plugin has its own copy and the Android app mirrors it in Kotlin
> (`MarkdownParser.kt`). All three now cover `icon`/`cadence`/`goal`/`countable`/`start`/
> `duration`/`reminders`, categories, Todo sub-folders/descriptions, the `⏰` time and the
> `## [[Note]]` sections of exported tasks.
