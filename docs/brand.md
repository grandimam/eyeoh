# eyeoh brand

The mark, the wordmark, color, type and icons, and the rules for using them.
The files are in `assets/`.

## The mark

A moon sliced into five bands, the middle three cut like clips on a
timeline. The bands keep the circle's own edge, the way jove's banded mark
does, so the two read as a family.

| File | Use |
|---|---|
| `assets/brand/mark.svg` | On dark backgrounds, which is everywhere in the app |
| `assets/brand/mark-on-light.svg` | On light backgrounds, in the deeper amber: sulfur is too pale on white |
| `assets/brand/mark-small.svg`, `mark-small-on-light.svg` | Under 48 px. Three thicker bands and one cut, so it holds up at 16 px |
| `assets/brand/app-icon.svg` | The macOS app icon: Apple's 824 px rounded square on a 1024 canvas |

`resources/icon.png` is the app icon rendered at 1024 px with a transparent
background, which electron-builder turns into the `.icns` and the Dock shows
while developing. After changing `app-icon.svg`, render it again:

```sh
npm run icon
```

It renders with Chromium, which draws the mark's arcs exactly, and saves plain
sRGB. (Quick Look renders onto white, which put a white square behind the icon
in the Dock; ImageMagick draws the small arcs as polygons.)

Don't rotate, outline, stretch or add effects to the mark, don't color it
outside the palette, and don't use the five-band mark under 48 px.

## The wordmark

`eyeoh`, always lowercase, in Space Grotesk 600 with −0.04em letter spacing.
In a lockup the mark sits to the left, about 1.3 times the wordmark's font
size tall, with a quarter of the font size between them.

## Color: Paper and Io

eyeoh has two themes, switched from the top bar and remembered: **Paper**,
light (the default), and **Io**, dark, where footage is the brightest thing on
screen. Both mark where you are in sulfur and what was cut in lava. The colors
are the `@theme` tokens in `src/ui/index.css`, so Tailwind classes use the
names below (`bg-panel`, `text-fg2`, `border-line`, `text-sulfur-ink`); Paper
overrides them on `<html data-theme="paper">`.

### Io (dark)

| Token | Hex | Role |
|---|---|---|
| `chrome` | `#100E0C` | The window, the top bar |
| `panel` | `#15120F` | The chat, the dock, the tool rail |
| `canvas` | `#0B0908` | Behind the boards |
| `raised` | `#221D18` | Hover, quiet buttons, disabled primary buttons |
| `line` | `#2B251F` | The few borders: between regions only |
| `boardline` | `#3A3229` | The outline of a board that isn't selected |
| `fg` | `#F1E9DC` | Text |
| `fg2` | `#B0A593` | Secondary text, what you wrote in the chat |
| `fg3` | `#918674` | Labels, hints, timecode tenths (passes 4.5:1 on `panel`) |
| `sulfur` | `#F2B33D` | Where you are, as a fill or outline: the selected board, the playhead, the current word's underline |
| `sulfur-ink` | `#F2B33D` | Where you are, as text |
| `sulfur-soft` | 15% sulfur | Selected tool, selected words, references to things on the canvas |
| `primary`, `on-primary` | `#F2B33D` on `#15120F` | The primary button |
| `mark` | `#F2B33D` | The mark |
| `lava` | `#E5532B` | What was cut or removed, and problems (passes 4.5:1 on `panel`) |

### Paper (light)

True neutral grays and black ink. Sulfur is too pale for text on white, so
amber text uses a deep brown amber, and the primary button is black.

| Token | Hex | Note |
|---|---|---|
| `chrome`, `panel` | `#FFFFFF` | |
| `canvas` | `#EDEDEC` | |
| `raised` | `#F2F2F1` | |
| `line` | `#E3E3E1` | |
| `boardline` | `#DADAD8` | |
| `fg` | `#121212` | |
| `fg2` | `#4F4F4F` | |
| `fg3` | `#6B6B6B` | 5.3:1 on white, 4.5:1 on the canvas |
| `sulfur` | `#E39B12` | Fills and outlines |
| `sulfur-ink` | `#8A5300` | 6.3:1 on white |
| `sulfur-soft` | `#FDF1D8` | |
| `primary`, `on-primary` | `#121212` on `#FFFFFF` | |
| `mark` | `#E09A1F` | As `mark-on-light.svg` |
| `lava` | `#C2410C` | 5.2:1 on white |

Captions are drawn over the video, so they keep sulfur for the spoken word in
both themes.

**Sulfur marks where you are:** the selected board, the playhead, the
selected tool, the current word, the thing a message refers to. Primary
actions use it too. **Lava marks what's gone:** cut words, removed parts,
errors. Nothing else gets color.


## Type

eyeoh is a tool, and its type should read like one (Final Cut, Resolve,
Figma), not like a web page.

- **The system's face** for the interface: SF Pro on a Mac, whose optical
  sizes are drawn for 11 px text; Segoe UI on Windows; Inter (bundled) where
  there's neither. Dense: 12 px is the body, 11 px for names and metadata,
  13 px only for the project's name and the chat. Medium (500) for names,
  never bold. Figures are tabular everywhere, so values don't jitter.
- **Section names** in small caps style (`t-label`: 10 px, 600, uppercase,
  +0.06em, the third text colour), as in a pro tool's inspector. Fields are
  rows, the name on the left in sentence case and a compact filled control on
  the right; no bordered web inputs.
- **Mono for time alone** (`t-tc`: SF Mono, JetBrains Mono bundled as the
  fallback, tabular, slashed zero): the clock, durations, the script's
  timestamps. And for code, where it's shown.
- **Space Grotesk 600** for the wordmark.
- The chrome isn't selectable text and has the arrow cursor, as in a native
  app; fields, the chat and code are selectable.

Instrument Sans stays bundled for captions, which are content, not chrome.
Everything is bundled or the system's (`@fontsource-variable/*`, SIL Open
Font License): the app loads nothing from the network.

## Shape

Borders only between regions. No cards, chat bubbles, pill chips or drop
shadows. Corners 3 px on boards, 6–8 px on controls. The interface doesn't
explain itself: no sentences describing what a control does.

## Icons

[Lucide](https://lucide.dev) on its 24 px grid, 1.75 stroke, round caps and
joins, through `lucide-react`. Lucide is ISC-licensed: ship its license
notice with the app. The selected tool gets a `sulfur-soft` tile with a
`sulfur` icon. Never emoji.

eyeoh's own icons are in `assets/icons/`, drawn in the same grammar so they
sit with Lucide's: `video-board`, `vertical-board`, `design-board`, `version`,
`playhead`, `split-here`, `reframe`, `ask-about-this`, `levers`, `cut-words`.
