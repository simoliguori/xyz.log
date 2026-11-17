# Violet Glass — the xyz.log design language

xyz.log is a quiet tool: a list of habits and tasks you look at many times a
day, usually out of the corner of your eye on a desktop or a home screen.
**Violet Glass** is the visual language that keeps it calm across three very
different clients — an Obsidian plugin, a Tauri desktop widget and an Android
app with Glance widgets — while giving it one recognisable identity: dark,
translucent surfaces lit by violet light.

- Values live in [`tokens.json`](tokens.json) (source of truth).
- A live specimen of every token and component is in [`preview.html`](preview.html)
  (open it in any Chromium-based browser).
- The per-client implementations are listed at the end of this page.

---

## 1. Principles

1. **Glass is a material, not a decoration.**
   There are exactly three thicknesses — *thin*, *regular*, *thick* — and the
   thickness says how far a surface floats above the canvas. Never stack two
   glass surfaces of the same thickness on top of each other; nest *fills*
   inside glass instead.

2. **Violet is light, not paint.**
   The accent behaves like something emitting light: a gradient fill with a lit
   top edge, a soft glow on things you completed, tinted light pools in the
   canvas. Large flat areas of saturated violet are avoided — selection uses a
   *tint* (`accentSoft`), only completion and primary actions get the full
   *fill*.

3. **Text stays solid.**
   Blur and translucency belong to surfaces, never to type. Text is always one
   of three opaque colors (`text`, `textMuted`, `textFaint`) and body copy keeps
   ≥ 4.5:1 contrast on the thickest tint it can land on.

4. **One accent, derived everywhere.**
   Users can change the accent (Obsidian theme, widget setting, Android
   setting). Every accent-related value — bright, soft, glow, fill, focus ring,
   heatmap levels, aurora — is *derived* from that single color, so any accent
   produces a coherent palette.

5. **Honest fallbacks.**
   Where a platform can't blur what's behind a surface (Glance widgets, Compose
   without RenderEffect) or the user asks for reduced transparency, the glass
   degrades to *tint + hairline stroke + top highlight* (or to a solid surface).
   It never fakes blur with screenshots or images.

---

## 2. Color

### Violet scale

Hue ≈ 255°. `600` is the default accent: the darkest step that still keeps
white labels at 4.5:1 on top of it.

| 50 | 100 | 200 | 300 | 400 | 500 | **600** | 700 | 800 | 900 | 950 |
|---|---|---|---|---|---|---|---|---|---|---|
| `#f4f1ff` | `#e9e3ff` | `#d3c8ff` | `#b7a6fb` | `#977ff3` | `#7d62ea` | **`#6c4fe0`** | `#5639b8` | `#3f2a8a` | `#2a1d5e` | `#171033` |

### Ink (neutrals)

Darks are never neutral grey — each carries a little of the brand hue, so the
canvas and the glass read as the same material.

| Token | Value | Use |
|---|---|---|
| `canvas` / ink‑950 | `#0b0912` | the page / window behind everything |
| `surfaceSolid` | `#151121` | glass replacement under reduced transparency, `<option>` lists |
| ink‑900…600 | `#110e1b` `#181426` `#221d33` `#2e2843` | solid approximations in static images |

### Text

| Token | Value | Contrast on `glass.thick` | Use |
|---|---|---|---|
| `text` | `#eeebf7` | ≈ 15:1 | content, labels |
| `textMuted` | `#a29bb8` | ≈ 7:1 | metadata, dates, group titles |
| `textFaint` | `#6f6886` | ≈ 3.5:1 | placeholders, counters, disabled — never essential info |
| `onAccent` | `#ffffff` | ≥ 4.5:1 on `accent` | text / glyphs on accent fills |

### Accent and its derivations

| Token | Formula | Default |
|---|---|---|
| `accent` | user / theme setting | `#6c4fe0` |
| `accentBright` | `mix(accent 55%, #fff)` | `#ae9eee` — headings, links, tags, outlines of unchecked boxes |
| `accentSoft` | `accent @ 22%` | selection tint: active tab, chips, `::selection` |
| `accentGlow` | `accent @ 45%` | glow around completed items and hovered primaries |
| `accentFill` | `linear-gradient(180deg, mix(accent 82%, #fff), accent)` | checked boxes, toggles on, primary buttons |
| `focus` | `0 0 0 3px accent @ 45%` | keyboard focus ring on every control |

### Aurora (canvas only)

The canvas is ink with three blurred light pools: **accent** top‑left,
**orchid** `#c062e0` bottom‑right, **indigo** `#4b57d6` top‑right. Orchid and
indigo exist *only* here — they never color a control or a word. They give the
glass something to refract, so blur is visible even on a plain desktop.

### Semantic

| Token | Value | Use |
|---|---|---|
| `danger` | `#e5708c` | overdue, destructive actions, highest priority |
| `warning` | `#e8a46a` | high priority |
| `success` | `#7fb39f` | low priority |
| priority lowest | `#648a7e` | |
| priority medium | `accentBright` | |

The warm hues are pushed toward rose and amber so they sit next to violet
without clashing; they are only ever used for small marks (dots, dates, text).

---

## 3. Materials (glass)

| Material | Tint | Backdrop | Use |
|---|---|---|---|
| **thin** | `rgba(30, 24, 54, .42)` | `blur(14px) saturate(1.5)` | bars and chrome (widget top bar) |
| **regular** | `rgba(24, 19, 44, .58)` | `blur(22px) saturate(1.6)` | tiles, cards, dashboard cells, widgets |
| **thick** | `rgba(18, 14, 34, .78)` | `blur(30px) saturate(1.6)` | modals, settings, pickers |

Every glass surface is made of the same four layers:

1. **tint** — the material color above;
2. **backdrop** — blur + saturation of what's behind (where supported);
3. **stroke** — 1px hairline `rgba(211, 200, 255, .12)` (`.22` on *thick*);
4. **highlight** — `inset 0 1px 0 rgba(255, 255, 255, .09)`, a lit top edge.

Inside glass, controls use **fills**, not more glass:

| Fill | Value | Use |
|---|---|---|
| `fill` | `rgba(211, 200, 255, .06)` | inputs, habit cards, empty heatmap cells, secondary buttons |
| `fillHover` | `.10` | hover |
| `fillActive` | `.16` | pressed |
| `scrim` | `rgba(6, 3, 16, .45)` + `blur(4px)` | behind modals |

### Elevation

| Level | Shadow | Use |
|---|---|---|
| 0 | none | fills inside glass |
| 1 | highlight + `0 8px 24px rgba(6,3,16,.35)` | tiles, cards |
| 2 | stronger highlight + `0 24px 70px rgba(6,3,16,.6)` | modals |
| glow | `0 0 12px accentGlow` | completed checks, toggles on, hovered primary |

### Reduced transparency

Under `prefers-reduced-transparency: reduce` the three tints become
`surfaceSolid`, the blurs become `none` and the aurora becomes flat ink. Because
everything reads the material *tokens*, no component needs its own override.

---

## 4. Typography

| Role | Family | Size (widget px) | Notes |
|---|---|---|---|
| display | NType82‑Headline → Space Grotesk | 30 | onboarding, splash word |
| title | headline | 18 | modal / settings titles, date header |
| heading | headline | 14 | section titles, in `accentBright` |
| body | Roboto Mono | 12 | tasks, habit names |
| caption | Roboto Mono | 11 | dates, descriptions |
| label | Roboto Mono, UPPERCASE, `0.12em` | 10–11 | group titles, categories, stat labels |

The Obsidian plugin expresses the same scale in `em` so it follows the user's
font size. Glance widgets use the system sans (custom fonts unsupported there).

---

## 5. Shape, space, motion

- **Radius:** `xs 4` checks · `sm 6` inputs · `md 8` buttons, tabs, habit cards ·
  `lg 12` tiles · `xl 16` modals, the widget window · `24` home‑screen widgets ·
  `pill` chips and toggles.
- **Space:** a 2px‑based scale `2 4 6 8 10 12 16 20 24 32`; tiles are separated
  by `10`, content inside glass is padded `10–14`.
- **Motion:** one curve, `cubic-bezier(0.22, 1, 0.36, 1)` (out‑quint).
  `120ms` for color/hover, `220ms` for state changes (toggle knob, collapse),
  `450ms+` only for entrances. Completing something "pops" (scale 1 → 1.28 → 1)
  and lights its glow. Under `prefers-reduced-motion` transforms are removed and
  only opacity changes remain.

---

## 6. Components

| Component | Rest | Hover | Active / on |
|---|---|---|---|
| **Tile / card** | glass regular, stroke, elevation 1 | — | edit mode: dashed `accent` stroke |
| **Tab** | transparent, `textMuted` | `fill` | `accentSoft` + `accent @ 55%` stroke + highlight |
| **Primary button** | `accentFill`, `onAccent`, highlight | + glow | — |
| **Secondary button** | `fill`, stroke | `fillHover` / `accentBright` stroke | — |
| **Danger button** | `fill`, `danger` text | `danger` fill, white text | — |
| **Check** | 1.5px `accentBright` outline | `fillHover` + faint glow | `accentFill`, white ✓, glow |
| **Counter** | outline, `textFaint` fraction | `fillHover` | `accentFill`, white, glow |
| **Toggle** | `fillStrong`, stroke | — | `accentFill` + glow, knob slides 220ms |
| **Input / select** | `fill`, stroke | — | focus: `accent`‑tinted stroke + focus ring |
| **Chip** | `accentSoft`, `accent @ 40–45%` stroke | — | — |
| **Heatmap cell** | `fill` | — | done: `accent` + small glow; today: `accentBright` outline |
| **Modal** | glass thick over a scrim, elevation 2 | — | — |

---

## 7. Per‑client implementation

| Client | Where | Glass |
|---|---|---|
| Windows widget | `apps/windows-widget/src/styles.css` (`--xl-*`) | full: aurora canvas (`.xl-app::before`, its opacity = the *Background opacity* setting) + `backdrop-filter`; the intro also uses the SVG refraction filter `#xl-glass` |
| Obsidian plugin | `obsidian-plugin/styles.css` (`--th-*`) | full in the dedicated view (aurora canvas); in note blocks the cards sit on the note background. Tokens are also scoped to the plugin's modals |
| Android app | `widget/Tokens.kt` → `Modifier.aurora()`, `Modifier.glass()` | tint + stroke over the aurora, no backdrop blur |
| Android widgets | Glance + `res/values/colors.xml`, `drawable/widget_bg.xml` | violet tint with the user's opacity; no blur |
| Icons | `src-tauri/icons/icon.svg` (source of all PNG/ICO), `drawable/ic_launcher_foreground.xml` | accent tile with a lit gradient on ink |

### Changing a value

1. Edit `design/tokens.json`.
2. Carry it into `:root` of the widget CSS, `.th-root` of the plugin CSS and
   `Tokens.kt` / `colors.xml`.
3. If it's the default accent, also update `DEFAULT_CONFIG` in
   `apps/windows-widget/src/backend.ts`, `default_accent()` in
   `src-tauri/src/config.rs` and `DEFAULT_ACCENT` in `data/Prefs.kt`.
4. Check `design/preview.html`.
