<p align="center">
  <img src="docs/images/logo-lockup.svg" alt="xyz.log" width="300" />
</p>

# xyz.log

A habit tracker and to-do list that lives in your notes. Everything is plain
markdown in a folder you already own — open it, edit it, `grep` it, sync it
however your vault already syncs. No database, no account, nothing to log into.

One Obsidian plugin plus a Windows desktop widget and an Android app, all reading
and writing the **same three files**, so what you tick off on your phone is there
on your desktop a moment later.

![xyz.log dashboard](docs/images/dashboard.png)

## The idea

Three markdown files in a folder. Every client reads and writes them; any folder
sync (Obsidian Sync, Syncthing, a shared drive — whatever you like) keeps your PC
and phone in step.

- `Habits.md` — habit definitions (YAML frontmatter)
- `Habit Log.md` — one line per completion; streaks and heatmaps are derived, never stored
- `Todo.md` — tasks in the Obsidian **Tasks** plugin's emoji syntax, with sub-folders and descriptions

Because it's all text, your data outlives this project. Full spec:
[docs/DATA_FORMAT.md](docs/DATA_FORMAT.md).

![Architecture](docs/images/architecture.svg)

**Want to try it?** Jump to [Install](#install): ten minutes, nothing to compile.

## The clients

- **Obsidian plugin** (`obsidian-plugin/`) — desktop + mobile. A dedicated view
  and drop-in ` ```xyz.log ` blocks for any note. Mobile gets a swipe between
  habits and tasks.
- **Windows widget** (`apps/windows-widget/`) — an always-on desktop gadget
  (Tauri): a modular, tile-based dashboard that pins to the wallpaper, skips the
  taskbar, starts on boot, and fires native notifications. An optional
  **bad-habits strip** docks under it.
- **Android app + widgets** (`android-widget/`) — a glass-styled app sharing the
  widget's look (fonts, colors), two home-screen
  widgets (tasks and habits side by side; bad habits), reminders via `AlarmManager`
  that survive a reboot, and **in-app updates** straight from GitHub releases.

On the same Wi-Fi the Windows and Android apps also pass changes to each other
**directly and at once**, with nothing to set up; everywhere else the vault's own
sync carries them ([details](docs/DATA_FORMAT.md#concurrency-and-sync)).

They share one parser and view-model (`packages/core`), so the three stay in
step instead of drifting apart.

## Install

Everything to download is in the
[latest release](https://github.com/simoliguori/xyz.log/releases/latest). It's a beta: keep
a copy of your vault, as you would with any new app that writes in it.

xyz.log is made for [Obsidian](https://obsidian.md) and a vault (it also works
[without](#without-obsidian)). To have the same data on PC and phone,
the vault must already be synced between them; with **Obsidian Sync** there is nothing else
to set up. Start from the plugin: it creates the folder the other two read.

### 1. The Obsidian plugin

It isn't in Obsidian's store yet, so it is copied in by hand, once:

1. Download **`xyzlog-obsidian-plugin.zip`** and extract it: you get a folder called `xyzlog`
   with three files in it (`main.js`, `manifest.json`, `styles.css`).
2. In Obsidian open *Settings → Community plugins*. If it asks, choose **Turn on community
   plugins**.
3. Next to *Installed plugins*, click the **folder icon**: your vault's `plugins` folder opens.
4. Drag the `xyzlog` folder in there, so that you have `plugins/xyzlog/main.js`.
5. Back in Obsidian, click the **refresh icon** next to the folder one and switch on **xyz.log**.

It creates a folder called `xyz.log` in your vault, with `Habits.md`, `Habit Log.md` and
`Todo.md`. You can move it: the plugin's settings say where to look.

**On the phone**: in *Settings → Sync* (on both devices) switch on **Installed community
plugins** and **Active community plugins**; the plugin arrives by itself. Then close and
reopen Obsidian on the phone. Without Obsidian Sync the two apps below still work, they only
need the folder.

### 2. The Windows app

1. Download **`xyz.log_0.3.2_x64-setup.exe`** and open it.
2. Windows may say *"Windows protected your PC"*, because the app isn't signed with a paid
   certificate: click **More info → Run anyway**.
3. Choose **Link your vault** and pick your vault's main folder: the app finds `xyz.log` in it.

It sits on the desktop and has no taskbar button. Its icon is by the clock: from there you
show it, hide it and choose **Launch on startup**. The bar with tabs and settings comes up
when the mouse rests at the top of the widget, and stays for five seconds. Tick **Pin this
view** at its right end to do without it: the widget stays on that view, and ✎ and ⚙ move to
the heading of the tasks (the settings bring the bar back). The settings (⚙) open in a window next to it, so
you see each change as you make it. ✎ arranges the current view: add, move, resize or remove
its tiles.

### 3. The Android app

Android 8 or later.

1. On the phone, download **`xyzlog-android-0.3.4.apk`** and open it. Android asks to allow
   installs from your browser: allow it. If Play Protect stops it, choose **More details →
   Install anyway**.
2. Choose **Link your vault** and pick the vault's main folder on the phone.
3. Allow notifications, if you want reminders.
4. For the widgets, hold an empty spot of the home screen → *Widgets* → **xyz.log**: one has
   tasks and habits, the other the bad habits. Hold a widget to change its settings:
   how see-through it is, the room between the rows, and whether it stays on one view without
   the bar at the top. Tapping its empty space opens the app on the list of that side.

### 4. Syncing

- **PC on and same Wi-Fi**: PC and phone talk to each other directly, and a change shows up
  at once. Nothing to set up.
- **Everywhere else**: changes travel with Obsidian Sync. Android freezes Obsidian when it
  isn't on screen, so the app has a **Sync** key at the bottom right: it opens Obsidian,
  shows how far the sync is and brings you back when it's done.
- **Settings** that have to agree (when the day ends, the order of the tasks, date format,
  language) are the same on every device: change them on one and the others follow.

### Without Obsidian

At the first start, or later in the settings, choose **Use without Obsidian**. The data is
then kept inside the app, in the same three files, and a linked vault stays as it was.

**PC and phone then sync only while they are on the same Wi-Fi.** To link them:

1. On the PC: *Settings → Link a phone without Obsidian → Show code*.
2. On the phone: *Settings → The PC's code*. Type it and press **Link**. Once is enough.

Pictures and files attached to a task don't travel this way, only the text does. Switch the
option off and pick a vault to go back: what you did meanwhile is merged into it.

### Updates

The Windows and Android apps tell you when there is a new version and install it if you
agree. For the plugin, for now, download the new files and copy them over the old ones. Your
settings and data stay.

Something broken or odd? [Open an issue](https://github.com/simoliguori/xyz.log/issues).

## Habits

- **Counters** — do a habit several times a day (water, meds); tap to add,
  with a compact `3⁄5` fraction when there's a daily goal.
- **Streaks with cadence** — "every day" or "every N days", your call.
- **Categories** — each with its own name and icon. Pick one while adding a habit, drag them
  into the order you want.
- **Any day** — the arrows over the list go back to the days before, to tick what you forgot.
  The ring in the row of dots shows which day you are on; the date takes you back to today.
- **GitHub-style heatmap** — the whole history, expandable per habit.
- **Reminders** — as many a day as you need. Right-click a habit (or hold it on the phone) and
  choose **Add a reminder**. Both the PC and the phone notify you.

The room between the rows is yours to set, for habits and tasks separately: *Settings → Row
spacing* on the phone, two sliders in the settings on the PC.

## Tasks

- Compatible with the **Tasks** plugin: due dates `📅`, priorities, done `✅`, `#tags`, and `⏰` event times.
- **Sub-folders** — group with `## list` / `### section` headings.
- **Subtasks** — indented `- [ ]` lines, at any depth. Ticking a task ticks what is under it.
- **Descriptions** — indented lines under a task, with clickable links.
- **Pinned** — keep what matters most in a group of its own, above everything. Drag a pinned
  task by its `⠿` to put it in order.
- **Your order** — by due date, priority or creation, with overdue tasks above or below the
  ones for today and later. The choice is the same in the app and in its widget.
- **Write as you think** — "call mum tomorrow 18:00" sets the date and the time by itself.
- **Export from any note** — hover a task list in a note (or use the command
  palette) and pick **Export tasks into xyz.log**: the open tasks land in a
  section named after the note, shown above all the others in the plugin and
  in the widgets, with a button that takes you back to the note.

## Bad habits

Track the things you want to *cut down* — cigarettes, coffee, pills, or your own with any
icon. Each one counts today's occurrences and a live **"time since last"** timer, with an
optional soft daily limit. They live under `badhabits:` in `Habits.md` and get their own
place: a row of chips under the desktop widget, a tab in the phone app and a **home-screen
widget**. Tap for one more, swipe left (or use −) to take one back.

## Import from TickTick

The app walks you through it (*Settings → Import → TickTick*, in every client):

1. Open [ticktick.com](https://ticktick.com) in a browser and sign in. The TickTick app isn't
   enough: backups are only made on the website.
2. Click your picture at the top left, then *Settings → Account → Backup & Import*
   ([TickTick's own guide](https://help.ticktick.com/articles/7055781405648748544)).
3. Generate the backup: a file called `TickTick-backup…csv` lands in your Downloads.
4. Pick that file in xyz.log. You see how many tasks it holds before anything is imported.

You get lists, kanban sections, dates and times, priorities, tags, descriptions, checklists,
subtasks and what is already done. Importing again adds only the tasks that aren't there yet.

TickTick leaves **habits** and **attached files** out of that file. Create the habits again;
where a task had a file you find its name, to download it from TickTick and attach it.
Check the tasks that had reminders or repeated, and close your account only once everything
matches.

## Modular blocks

Drop a code block in any note and compose what you want (one option per line):

```xyz.log
header
habits
todos
```

| Option | Shows |
|---|---|
| `habits` | the habits section |
| `todos` | the to-do list, grouped by due date |
| `folders` | tasks grouped by **list → section**, with descriptions and links |
| `cross` | the dashboard: tasks left, habits + selectable history right |
| `habit: <id>` | a single habit with its heatmap |
| `header` | a heading with today's date |

An empty block gives you habits + todos. Each block is interactive and
live-updates when the files change. The block language is `xyz.log` (`xyzlog` works
too).

## Language

The interface ships in **English** and switches to **Italian** in the plugin
settings (*Settings → xyz.log → Language*).

## Look & feel

Charcoal and greys, with colour only where it means something. Every tap answers with
movement and a soft sound, the same on PC and phone. The accent is neutral by default
and yours to change; in Obsidian it follows your theme. See
[docs/DESIGN.md](docs/DESIGN.md).

## Build — Obsidian plugin

```bash
cd obsidian-plugin
npm install
npm run build
```

Copy `main.js`, `manifest.json` and `styles.css` into
`<vault>/.obsidian/plugins/xyzlog/`, then enable **xyz.log** in *Settings →
Community plugins*. On first run it creates `Habits.md`, `Habit Log.md` and
`Todo.md` in the data folder.

## Build — Windows widget (Tauri)

```bash
cd packages/core && npm install        # shared logic
cd ../../apps/windows-widget && npm install
npm run dev                             # frontend preview at http://localhost:5177
npm run tauri dev                       # native app (needs Rust: https://rustup.rs)
npm run tauri build                     # .exe installer (NSIS)
```

The frontend runs in any browser against sample data (open `/strip.html` for the
docked bad-habits strip); the native build needs the Rust toolchain.

## Build — Android app

![Home-screen widgets](docs/images/phone-widgets.png)

```bash
cd android-widget && ./gradlew assembleDebug   # needs the Android SDK + JDK 17
```

### Shipping a release (maintainers)

Releases are built and signed by GitHub Actions
([`.github/workflows/android-release.yml`](.github/workflows/android-release.yml)).
One-time setup — create a signing keystore and add it as repository secrets, since
in-place updates need the **same** signing key every time:

```bash
keytool -genkey -v -keystore release.jks -alias xyzlog \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 release.jks          # paste into the ANDROID_KEYSTORE_BASE64 secret
```

Add secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Then ship a version by tagging:

```bash
git tag android-v0.2.0 && git push origin android-v0.2.0
```

The workflow builds the signed APK, sets `versionName` from the tag and a
monotonic `versionCode` from the run number, and publishes the release with the
APK and a `latest-android.json` that the in-app updater reads.

## Status

Beta, in daily use on Windows 11 and Android since the end of 2026. What still wants more
testing: other Windows setups (several monitors, scaling), phones from other makers, and
vaults synced with something other than Obsidian Sync.

## Structure

```
docs/DATA_FORMAT.md     the shared markdown format
docs/PLAN.md            architecture notes and roadmap
docs/DESIGN.md          the design language, in short
design/system/          the design system: tokens, components, motion, sound
packages/core/          shared TypeScript logic (parser, view-model, i18n) + tests
obsidian-plugin/        Obsidian plugin
apps/windows-widget/    Tauri desktop gadget (TS frontend + Rust shell)
android-widget/         Kotlin app + home-screen widgets
```

## License

MIT — see [LICENSE](LICENSE).
