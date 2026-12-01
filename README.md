<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mark.svg">
    <img src="assets/brand/mark-on-light.svg" width="96" height="96" alt="The eyeoh mark: a moon sliced into bands, cut like clips on a timeline">
  </picture>
</p>

# eyeoh

**Edit video by saying what you want.** Open a recording, ask for "cut the
dead air, add captions, and make a 9:16 version", and watch eyeoh's AI edit it.
You can always take over by hand: trim a clip, delete words from the
transcript, drag a title.

eyeoh is a desktop app for macOS and Linux. Your footage stays on your
computer. Only the transcript and a few small frames go to the model.

> [!NOTE]
> **Early.** Open a recording and eyeoh imports it into a project folder: a
> working copy that always plays, the transcript word by word, shots with a
> frame each, silences and loudness. Select words in the transcript and press
> ⌫ to cut them; the board plays the cut at once, ⌘Z undoes, and Export
> renders it at full quality. Or ask in the chat ("cut the long pauses and the
> filler words, and add captions", "add a title card", "make a thumbnail from
> a frame", "make a 9:16 version and zoom in when I click") and watch Claude
> edit it. Design boards (thumbnails, posts, stories, end cards) sit beside
> the video on the canvas: ask for them ("three thumbnail options"), or edit
> them by hand: select, move, retype, restyle in bundled fonts, drop in
> images. Videos export in presets from full size to a small file; designs
> as PNG, PNG @2x or JPEG.
> The plan is in [docs/design.md](docs/design.md).

## What it's for

eyeoh starts with **screen recordings and product demos**. A narrated
recording goes in. A tight cut comes out, with captions, a title card, an end
card and a 9:16 version for social.

**What eyeoh isn't:**

- **Not a pro editor.** No multi-track timeline, keyframe graphs or color
  wheels. The interface is a chat and a stage.
- **Not a video generator.** eyeoh edits footage you bring.
- **Not your footage on someone else's server.** Importing, transcribing and
  rendering all run on your machine.

## How it works

The AI never touches pixels. It edits a **project file** that describes the
cut: which parts of which recordings play, plus titles, captions and audio
settings. The stage plays the project at once, and only export renders a video
file. So every change can be undone, three versions of a cut cost almost
nothing, and the AI can only make changes that eyeoh's actions allow.
[More in the design](docs/design.md#the-one-rule-the-ai-edits-the-project-never-the-pixels).

## Development

You need Node 22 or later, ffmpeg, and whisper.cpp for transcripts:

```sh
brew install ffmpeg whisper-cpp
npm install
npm run fetch-model   # the speech model, once per machine (about 142 MB)
echo 'OPENROUTER_API_KEY=sk-or-…' > .env   # for the AI; .env is ignored by git
```

The AI is Claude Opus 5.5 through [OpenRouter](https://openrouter.ai), with
your key. A request on a short recording costs a few cents; the chat shows
what each one cost.

Then:

```sh
npm run dev               # the UI on a Vite dev server, inside the Electron window
npm run dev -- demo.mov   # the same, opening a video
npm run check             # typecheck and tests, including a real import and export
npm run smoke             # build, open the app hidden, then import, cut, undo, redo,
                          # caption and export a test video, make and export a
                          # thumbnail, zoom on a click, make and export a 9:16
                          # version, design a thumbnail by hand, end to end,
                          # and quit
EYEOH_SMOKE_AI=1 npm run smoke   # the same, plus one real AI request (about a cent)
npm run dist              # package for macOS (a DMG per CPU) into dist/release
```

Imported videos go into a project folder in `~/Movies/eyeoh`, and exports
into its `exports/` folder. Without the model or `whisper-cli`, importing
still works and says why there's no transcript (and there's nothing to cut by
hand yet).

Packaged apps carry their own `ffmpeg`, `ffprobe` and `whisper-cli`. Put them
in `resources/bin/<arch>/` (`arm64` or `x64`) before `npm run dist`; see
[resources/bin/README.md](resources/bin/README.md).

<details>
<summary><b>Repository layout</b></summary>

```
src/main/      Electron's main process: the window, menus, the eyeoh: and
               eyeoh-media: protocols, file dialogs
src/preload/   window.eyeoh, the UI's only way to the rest of the app
src/worker/    a separate Node process for heavy work: probing, import and
               export, and later the AI loop
src/shared/    the project file's schema, edits to it, and the IPC channels
src/ui/        the React UI
resources/bin/ ffmpeg, ffprobe and whisper-cli, bundled per CPU
scripts/       packaging hooks
docs/          the design
```

</details>

## The name

eyeoh is Io, spelled out: the innermost of Jupiter's large moons, and the most
volcanically active world in the solar system. It keeps reshaping its own
surface. It's a sibling of [jove](https://jove.run), and its mark is a moon cut
like clips on a timeline. The mark, colors, type and icons are in
[docs/brand.md](docs/brand.md).

## License

[MIT](LICENSE)
