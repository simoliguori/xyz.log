# Android widget parity + instant PC <-> phone link

## Why
The phone widget has to be usable every day next to TickTick, and an edit on the PC has to
show up on the phone right away. Measured on 2026-12-30 (Obsidian Sync, both on Wi-Fi):
0.4-11 s with Obsidian in the foreground on the phone, **never** with it in the background
(Android freezes it). A widget fed only by Obsidian Sync can't be live.

## Widget
- One card, three views from the header: **Overview** (tasks | habits side by side, as on
  the desktop), **Tasks**, **Habits** (two columns, 7-day strip). Bad habits are **not** in it: they have
  their own widget (one tile each) to place beside it.
- Density of the TickTick widget. Box = complete, text = open the task sheet. A completed
  task stays struck through for a few seconds and can be tapped back.
- Neutral (monochrome) highlight by default; the vault accent is opt-in. Red only for overdue.
- Transparency applies to the card, never to the text; the clearer the card, the more the
  quiet colours lean towards white, with a soft shadow, so they read on any wallpaper.
- `+` opens a native quick-add sheet over the home screen.

## Sync
Files stay the only source of truth; any vault transport keeps working. On top of it:
- **Link**: an encrypted channel on the local network. The phone listens (foreground service),
  the PC dials out, so no Windows Firewall rule is needed. No pairing: the key is a `link:`
  line in the frontmatter of `Habits.md`, created by the first app that finds none, so it
  reaches the other device through the vault's own sync. Whoever can read the vault can use
  the link, which gives access to those same three files and nothing else.
- **Three-way merge** by line against the last content both sides had, so parallel edits
  (both append at the end of the log) are kept. Used by the link and by every app write.
- Leftovers of other transports are folded in: `conflicted copy` files (Dropbox, Obsidian),
  `.sync-conflict-` files (Syncthing) and git conflict markers.
- An empty or missing file never overwrites a good one.

## Approaches considered
1. Only Obsidian Sync: nothing to build, but not live (see above).
2. Unofficial Obsidian Sync client on the phone: live everywhere, but needs the account
   password and an undocumented protocol. Rejected.
3. Third-party push relay (ntfy, FCM): live everywhere, but routes private data through
   someone else. Rejected as default.
4. **LAN link + Obsidian Sync away from home** (chosen).
5. The official Obsidian Headless client inside the phone app, with its own copy of the
   vault: live everywhere without opening Obsidian, but it needs a Node runtime on the phone
   and a second Obsidian login. Possible later, not part of this.
