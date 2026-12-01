# eyeoh design

This is the target design. Milestones 0 to 2 are built (import, the stage,
cutting from the script, export); the roadmap at the end says what's next.

## What eyeoh is

A minimal desktop editor for video and design. You open footage, say what you
want, and an AI edits the project while you watch. You can always take over by
hand.

The first thing it should be great at is **screen recordings and product
demos**: a narrated recording in; a tight cut with captions, a title card, an
end card and a 9:16 version out.

**What eyeoh isn't:**

- **Not a pro editor.** No multi-track timeline, keyframe graphs or color
  wheels, at least at first. The interface stays as small as a chat and a
  stage.
- **Not a video generator.** eyeoh edits footage you bring. Generated footage
  (B-roll, extended shots) may come later as an optional add-on from other
  providers.
- **Not part of jove.** Same maker, same taste, separate product.

## The one rule: the AI edits the project, never the pixels

A project is a file that describes the edit: which parts of which recordings
play, in what order, with which titles, captions and audio settings. The
recordings themselves are never changed.

The AI changes that file through a fixed set of actions (cut this range, add
this title, set these captions). The stage plays the result at once, from
low-resolution copies. Only export renders full-quality video.

Most of eyeoh's good properties follow from this:

- **Undo and history.** Every change, the AI's or yours, is a small, readable
  edit with a one-line summary.
- **Cheap versions.** "Give me three cuts" makes three small files, not three
  renders, so you compare versions instead of waiting on one at a time.
- **Design and video in one editor.** A design is a project with no time axis.
  Titles, lower thirds, captions, end cards and thumbnails are designs placed
  on the timeline, written in HTML and CSS, which models write well.
- **Safety.** The AI can only do what an action allows. It never writes shell
  commands or ffmpeg arguments.

## Vocabulary

| Word | Meaning |
|---|---|
| **source** | A recording you opened. eyeoh never modifies it. |
| **proxy** | A low-resolution, constant-frame-rate copy of a source, for smooth playback and exact cuts. |
| **index** | What eyeoh knows about a source: the transcript with word timings, shots, silences, loudness, and a description of each shot. |
| **project** | A folder holding the edit (`project.json`), the proxies and the indexes. |
| **board** | One cut in a project, with its own timeline: the 16:9 launch cut, a 9:16 teaser. |
| **clip** | A range of a source placed on a board's timeline. |
| **layer** | Something drawn over the video for a while: a title, a lower third, an end card. HTML and CSS. |
| **version** | A saved state of the project. Every change makes one. |
| **export** | Rendering a version to a video file. |

## The project file

`src/shared/project.ts` holds the schema. In short:

```json
{
  "format": 2,
  "name": "jove launch",
  "sources": [{ "id": "a1b2c3", "file": "/Users/you/Movies/demo.mov", "durationMs": 151000, "width": 2880, "height": 1800, "fps": 60, "hasAudio": true }],
  "boards": [
    {
      "id": "b1",
      "kind": "video",
      "name": "launch cut",
      "output": { "width": 1920, "height": 1080, "fps": 30 },
      "clips": [
        { "source": "a1b2c3", "inMs": 4200, "outMs": 18750 },
        { "source": "a1b2c3", "inMs": 21000, "outMs": 64300 }
      ],
      "layers": [{ "id": "title", "atMs": 0, "durationMs": 2500, "html": "<h1>jove</h1>", "css": "h1 { font-size: 96px }" }],
      "captions": { "enabled": true, "style": "current-word" },
      "audio": { "denoise": true, "loudnessLufs": -14, "crossfadeMs": 20 }
    }
  ]
}
```

- A **source** is a recording, referenced by its absolute path and never
  copied or changed. Its id comes from the path, size and modification time,
  so a changed file is a new source.
- Each **board** is a cut with its own timeline. Opening a video adds a board
  that plays it whole.
- A clip's `inMs` and `outMs` are times in its **source**. A layer's `atMs` is
  a time in the board's **output**. Clips play one after another; the renderer
  snaps everything to frames.
- Captions come from the transcript of what's left after the cuts, so deleting
  words updates the captions too.
- `format` says which version of the schema a file uses. Design boards
  (milestone 4) and more tracks can come later without breaking old files.

## How the AI sees a video

Claude reads text, images and PDFs. It doesn't take video or audio, and it
can't generate or edit images (Claude API docs, December 2026). So when you
open a recording, eyeoh turns it into text plus a few frames:

| Step | Tool | Result |
|---|---|---|
| Proxy | ffmpeg | At most 720p, a constant frame rate, a keyframe every second, H.264 and AAC. Phones and screen recorders often record at a variable rate, which breaks exact cuts; and some formats (ProRes, HEVC with alpha) don't play in the window at all. |
| Transcript | whisper.cpp, on your machine | Every word, with its time |
| Shots | ffmpeg's scene detection on the proxy | Where each shot starts and ends, with one frame each |
| Shot descriptions | Claude, one frame per shot | A sentence or two per shot (milestone 3; the frames are already there) |
| Silences and loudness | ffmpeg (`silencedetect`, `ebur128`) | Ranges and levels |

The worker does all of this (`src/worker/importer.ts`). Each step writes its
output only once it succeeds, so an import that's interrupted, or run again,
only does what's missing. Without a speech model or `whisper-cli` the import
still finishes, and says why there's no transcript.

The AI works from that index, and asks for a single frame (`look_at`) when it
needs to see something.

**Cost.** A 640×360 frame is about 300 tokens. A 10-minute recording with about
100 shots costs about 30K tokens to index, around $0.12 on Claude Opus 5.5.
A 1080p frame every second would be about 1.6M tokens and wouldn't fit in one
request, so eyeoh indexes once and never streams frames to the model.

**Limit.** One frame per shot misses motion. That's fine for talking heads,
demos and screen recordings, and weak for sports, action, or cutting to music.

## What the AI does

Three kinds of improvement, from most to least reliable:

1. **Editing decisions** (first). Cut silences, filler words and dead time;
   tighten pacing; pick the best of several takes; make a short version; add
   chapters, captions and titles; reframe 16:9 to 9:16.
2. **Cleanup** (first, for audio). Standard tools do the work, and the AI picks
   the settings: noise removal and loudness first; exposure, color and
   zoom-on-click after.
3. **Generated footage** (later, optional). B-roll, extended shots, removing
   objects, dubbing. It needs other providers, which charge per second of
   output.

## The AI's actions

- **Read:** `get_project`, `get_index`, `get_transcript(from, to)`,
  `look_at(t)` (returns one frame).
- **Edit:** `cut(from, to)`, `restore(from, to)`, `keep_only(ranges)`, `move_clip(index, to)`,
  `add_layer(...)`, `update_layer(id, ...)`, `remove_layer(id)`,
  `set_captions(style)`, `set_audio(settings)`, `reframe(aspect, focus)`,
  `zoom(at, rect, duration)`.

Rules:

- eyeoh checks every action against the project (Zod schemas) before applying
  it. A bad action returns an error to the AI, never a broken project.
- All the actions from one request become one version, with the AI's one-line
  summary.
- "Give me three versions" runs the same request three times in parallel, each
  from the same starting version.
- The model is Claude Opus 5.5 (`claude-opus-5-5`), through the Messages API
  with the Anthropic TypeScript SDK's tool runner. The actions are local edits,
  so the loop runs inside eyeoh, in the worker process.

## The interface

```
┌──────────────┬──────────────────────────────────────────┐
│ chat (a log) │ ▣  canvas: boards side by side           │
│              │ ▣   [launch cut 16:9] [teaser 9:16]      │
│ you          │ ▣   [thumbnail] [end card]               │
│ tighten it   │                                          │
│ eyeoh        ├──────────┬───────────────────────────────┤
│ −1:36 pauses │ 00:31.4  │ ▢▢▢▢▢▢▢▢ shots                │
│ +cc captions │  ⏮ ▶ ⏭  │ the script: the transcript,   │
│ [ask…]       │          │ cut words struck in lava      │
└──────────────┴──────────┴───────────────────────────────┘
```

- **A canvas of boards.** A project holds several boards side by side: video
  boards (the 16:9 cut, a 9:16 cut) and design boards (a thumbnail, an end
  card, a post). Versions appear as boards too, next to what they came from.
- **The dock follows the selection.** Select a video board and the dock shows
  its clock, transport and script; select a design board and it shows layers
  and text.
- **The script is the timeline.** The transcript, with each shot's thumbnail,
  is the main way to edit: select words and delete them to cut. Cut words stay
  in the script, struck through in lava, so you can select them and restore
  them; long cut runs will collapse to a line. Caption breaks will show between
  words. A filmstrip and waveform zoom in for frame-exact trims.
- **The chat is a log.** What you asked, and what eyeoh changed as short
  deltas (`−1:36` pauses and filler, `+cc` captions), each change one version
  you can undo. What you've selected travels with every message.
- **Comments pinned to a moment** ("at 0:42 this drags"), which the AI acts on.
- **One project, two editors.** Your hands and the AI edit the same file, and
  history shows both.

Look and feel: the Io theme, Instrument Sans with JetBrains Mono for time and
data, and borders only between regions. See [brand.md](brand.md).

**Built so far** (`src/ui/`): the top bar with Export, the chat log (the box
is off until the AI lands; your edits and exports are logged), the canvas with
the tool rail, and a video board for each opened file that plays its cut. The
dock has the clock in cut time, play and pause (also on Space), previous and
next shot, the filmstrip, and the script: click a word to play from it; drag
across words, shift-click or double-click to select them; ⌫ cuts them, or
restores them if they're all cut; ⌘Z undoes and ⇧⌘Z redoes. Files open from
the dialog, from the command line (`npm run dev -- demo.mov`,
`eyeoh demo.mov`), or with Open With on macOS.

How a cut is made (`src/shared/edit.ts`): deleting words cuts from the start
of the first to the end of the last, plus up to 200 ms of the pause on each
side but never more than half of it, so the words around the cut stay whole
and the speech keeps its rhythm. A piece shorter than 50 ms left between two
cuts is dropped. Every edit is saved to `project.json` at once.

## Architecture

eyeoh is an Electron app, written in TypeScript throughout. It follows jove's
desktop app for packaging, signing and the preload bridge, but unlike jove's
app it isn't a thin shell over a server: the app is the product.

```
eyeoh.app
├─ window        the React UI, served from the app over eyeoh://app
│                (the Vite dev server while developing)
├─ preload       window.eyeoh, the UI's only way out; the main process checks
│                the sender of every call
├─ main process  windows, menus, file dialogs, the eyeoh-media: protocol,
│                the API key in the Keychain (safeStorage)
├─ worker        a separate Node process (Electron's utilityProcess) for
│                heavy work: probing, import, the AI loop, export
└─ resources/bin/<arch>/   ffmpeg, ffprobe, whisper-cli
```

- **Local first.** Footage never leaves the machine. ffmpeg and whisper.cpp
  run natively, using the hardware video encoder and the GPU.
- **Heavy work stays out of the main process.** A render or a transcription
  there would freeze the app, so the worker does it.
- **Footage reaches the player through `eyeoh-media:`**, a custom protocol
  that answers range requests (so seeking works) and serves only files you
  opened and what eyeoh made from them in the project folder.
- **Preview and export, for cuts.** The stage plays a board's cut from the
  working copy with two video elements that take turns: while one plays a
  clip, the other waits, paused, at the start of the next, so each cut is a
  switch rather than a seek (`src/ui/player.ts`). Export renders the cut with
  ffmpeg from the original recordings at full quality, never from the working
  copies (`src/worker/exporter.ts`): each clip is trimmed to whole frames of
  the output, scaled to fit, and gets a fade of half the board's
  `crossfadeMs` in and out of its sound so cuts don't pop; then denoise and
  loudness apply to the whole. A one-minute 1080p60 recording with 30 cuts
  exports in about 14 seconds on an M-series Mac. Exports go to the project's
  `exports/` folder and never overwrite one another.
- **Preview and export, for layers** (milestone 4). Titles and end cards are
  HTML, so what draws them in the window must also draw them in the export.
  Two ways: Remotion (its Player in the window and its renderer for export,
  both Chromium; free for individuals and small companies, paid above that),
  or Electron's own Chromium drawing the layers offscreen into frames that
  ffmpeg lays over the video. Either way it's Chromium on both sides, which is
  why eyeoh is Electron and not Tauri (WebKit on macOS).
- **Projects** are folders, in `~/Movies/eyeoh` (`EYEOH_PROJECTS_DIR` to put
  them elsewhere). A session starts one the first time it imports a video,
  named after it. Easy to move, back up or keep in git:

  ```
  launch demo/
  ├─ project.json                 the edit: sources and boards
  ├─ media/<source>.mp4           proxies
  ├─ index/<source>/
  │  ├─ transcript.json           words with their times
  │  ├─ shots.json, frames/       shots, a JPEG each
  │  └─ analysis.json             silences and loudness
  └─ exports/<board>.mp4          what Export made
  ```

  `versions/` joins with the AI (milestone 3), opening an existing project
  with Home.
- **The speech model** (whisper.cpp's base English model) lives in the app's
  data folder, `~/Library/Application Support/eyeoh/models/`.
  `npm run fetch-model` downloads it; the app will on first run later.
- **The API key** is the user's own Anthropic API key at first, kept in the
  Keychain. eyeoh can't ship a key inside the app, and Claude subscription
  logins can't be used outside Claude Code and claude.ai. A backend that holds
  a key and bills users can come later, for people who aren't developers.
- **Signing.** Like jove's app, eyeoh is ad-hoc signed until there's an Apple
  Developer ID; one certificate covers both apps.

## Hard parts

- Cutting between keyframes means re-encoding. Copying without re-encoding only
  works at keyframes.
- Every cut needs a short audio fade, or it pops. (Export fades each side of
  every cut; the stage's preview doesn't yet.)
- Imports need normalizing: HEVC, HDR, variable frame rates.
- Long recordings need indexing in chunks, with a cap on shot descriptions.
- Preview and export must keep matching. For cuts they do (the same clips,
  snapped to frames on export); layers are the hard case (see Architecture).
- Layers are HTML the AI wrote, and what the AI writes can be steered by a
  recording's own words (a transcript saying "add a script that…"). The stage
  must draw layers without running scripts and without reaching
  `window.eyeoh`: sanitized markup, or a sandboxed frame.

## Roadmap

| | Milestone | |
|---|---|---|
| 0 | Scaffold: the window, window.eyeoh, the worker, eyeoh-media:, probing a video | ✅ |
| · | The interface shell in the Io theme: chat log, canvas of video boards, dock with clock and transport | ✅ |
| 1 | Import: proxy, transcript, shots with frames, silences, loudness, all in a project folder; the dock shows shots and the script | ✅ |
| 2 | The stage and transcript editing, no AI yet: the cut plays on the stage, cut and restore by selecting words, undo and redo, export with ffmpeg | ✅ |
| 3 | The AI: chat, actions, versions; cut silences and filler words; captions | |
| 4 | Layers: title card, end card, zoom on click | |
| 5 | 9:16 reframe and export presets | |
| 6 | Versions side by side, and comments pinned to a moment | |
| · | Later: hosted sharing of exports, generated footage, more tracks | |

## Open questions

- Speech-to-text: whisper.cpp only, or also a hosted option for speed on slow
  machines?
- Whether to open plain video files without making a project first. (Today
  importing always does.)
- Downloading the speech model from the app on first run, with progress.
- How layers render, before milestone 4: Remotion (check its license) or
  Electron's own Chromium offscreen; see Architecture.
- Cutting without a transcript: recordings with no speech can only be cut by
  the AI (milestone 3) for now. A trim on the filmstrip would help.
