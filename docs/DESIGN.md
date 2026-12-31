# Design language

xyz.log stays open all day, on a desktop and on a home screen. So it is quiet until you
touch it, and pleasant when you do. The full system, with live previews, lives in
[`design/system/`](../design/system/) (in Italian); this page is the short version.

![xyz.log on the desktop](images/dashboard.png)

## Principles

1. **Neutral at rest.** Charcoal and greys. Colour only means something: overdue, a priority, a limit reached.
2. **Every touch answers.** A key sinks at once and comes back up. A tick is seen, heard and, on the phone, felt.
3. **Soft, not loud.** Round, low sounds; lights that fade; small bounces.
4. **The same everywhere.** PC, app and widgets share icons, scenes and sound samples. Only the size changes.
5. **The logo doesn't adapt.** You choose the accent; the logo keeps its colours.

## Where each thing is defined

| What | Source | Also used by |
|---|---|---|
| Colours, sizes, radii | `design/system/tokens.json` | `styles.css`, `Tokens.kt` |
| Icon scenes and glows | `apps/windows-widget/src/motion.ts` | Android frames, by `node android-widget/gen-icons.mjs` |
| Sounds | `apps/windows-widget/src/tones.ts` | Android samples, by the same script |
| Press and tick feedback | `apps/windows-widget/src/press.ts` | the phone app, which hosts the same UI |
| Turning from one section to the next | `apps/windows-widget/src/pager.ts` | the phone app |
| Putting pinned tasks in order | `apps/windows-widget/src/dragorder.ts` | the plugin (same file) |
| Order and groups of tasks | `packages/core/src/viewmodel.ts` | `MarkdownParser.kt` |
| Lines that join subtasks | `packages/core/src/outline.ts` | `MarkdownParser.kt`, the plugin |

After changing motion, sounds or styles, run `node design/build.mjs` to refresh the previews.

## Rules worth remembering

- A row that is done waits for its tick, then closes; the rows below slide up. Nothing jumps.
- A task with subtasks ticks them one by one, top to bottom, then the whole block leaves together.
- A habit with several times a day has a sliced box. Once complete, one tap takes it back to zero.
- Overdue tasks: under the ones for today and later, the latest first. With "overdue on top" off they have no group of their own, only a red date.
- Habits look like tasks: plain rows, the same box, the same field and keys. Only an open habit has a ground of its own.
- Pinned is the one group in a box, a thin faint line with a 4% fill of the same white: it outranks everything else in the list.
- The keys of the "add" row are 24 px on the PC (a mouse) and 38 px on the phone (a finger).
- What can be moved says what moves: its grip sits in the middle of the group and lights up the group's ground.
- Sections on the phone are pages side by side: they follow the finger, and the lit tab moves with them.
- The habits can show an earlier day. Its dot has the full ring, today's keeps a faint one, and the day's name is filled until you are back on today, which happens by itself after five minutes.
- A setting that changes how things look is set with the things in sight: a window beside the widget on the PC, a low panel under the list on the phone, over the home screen for the widgets.
- The room between the rows is the user's (`--task-gap`, `--habit-gap`); 3 px is the default.
- The bar on the PC opens after the cursor has rested at the top for 0.7 s, never while it is on a key, and stays 5 s. With the view pinned there is no bar: ✎ and ⚙ sit in the heading of the tasks, borderless and muted.
- A list shows its scrollbar only while the mouse is on it.
- The widget without its bar keeps one small "+", in line with the first row.
- On the phone, a sheet slides up from the bottom while the background darkens where it is.
- With reduced motion on, bounces and scenes go away; state, sound and vibration stay.
