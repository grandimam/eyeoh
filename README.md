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
> **Early.** The app opens videos as boards on a canvas and imports them: a
> working copy that always plays, the transcript word by word, shots with a
> frame each, silences and loudness, all saved in a project folder. Nothing
> edits yet. The plan is in [docs/design.md](docs/design.md).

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
```

Then:

```sh
npm run dev               # the UI on a Vite dev server, inside the Electron window
npm run dev -- demo.mov   # the same, opening a video
npm run check             # typecheck and tests, including a real import
npm run smoke             # build, open the app hidden, import a test video end to end, quit
npm run dist              # package for macOS (a DMG per CPU) into dist/release
```

Imported videos go into a project folder in `~/Movies/eyeoh`. Without the
model or `whisper-cli`, importing still works and says why there's no
transcript.

Packaged apps carry their own `ffmpeg`, `ffprobe` and `whisper-cli`. Put them
in `resources/bin/<arch>/` (`arm64` or `x64`) before `npm run dist`; see
[resources/bin/README.md](resources/bin/README.md).

<details>
<summary><b>Repository layout</b></summary>

```
src/main/      Electron's main process: the window, menus, the eyeoh: and
               eyeoh-media: protocols, file dialogs
src/preload/   window.eyeoh, the UI's only way to the rest of the app
src/worker/    a separate Node process for heavy work: probing, and later
               import, the AI loop and export
src/shared/    the project file's schema, and the IPC channel names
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
