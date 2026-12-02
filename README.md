<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/mark.svg">
    <img src="assets/brand/mark-on-light.svg" width="112" height="112" alt="The jove mark: a banded planet, like a synthwave sun">
  </picture>
</p>

<h1 align="center">io</h1>

<p align="center">
  <b>The design studio built on AI, and built out by everyone.</b><br>
  Say what you want; io's agent makes the cut, the captions, the thumbnail.<br>
  Bring your own effects, filters, sounds and tools: every one is a plugin.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/family-jove-1b1b1f" alt="Part of the jove family">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/platform-macOS-lightgrey" alt="macOS">
  <img src="https://img.shields.io/badge/plugins-effects%20%7C%20components%20%7C%20recipes%20%7C%20MCP-8A2BE2" alt="Plugins: effects, components, recipes, MCP">
  <img src="https://img.shields.io/badge/status-early-orange" alt="Early status">
  <a href="https://x.com/thegrandimam"><img src="https://img.shields.io/badge/follow-%40thegrandimam-black?logo=x" alt="Follow @thegrandimam on X"></a>
</p>

<p align="center">
  <a href="#what-io-is">What io is</a> ·
  <a href="#bring-your-own">Bring your own</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#the-jove-family">The jove family</a> ·
  <a href="docs/design.md">Design</a> ·
  <a href="#who-built-it">Who built it</a>
</p>

---

## What io is

io is a video and design studio for creators, built from the ground up on
AI. There's no wall of panels to learn. You open a folder of recordings,
pictures and music, and ask: *"cut the dead air and add captions"*, *"three
thumbnails in my brand"*, *"a Short from the best part"*. io's agent reads
the project, plans, does the work with real tools, checks what it made, and
asks when the call is yours. Everything it does is on the canvas, and you
can take over by hand at any point.

What makes io different is that **everything it can do is a plugin**. The
look of a video, a transition, a title card, a slash command, a stock
footage service: each is a file or a tool that anyone can write and share,
and the agent picks it up the moment it's there. io ships a good set. The
rest comes from you.

- **Built on AI, not bolted on.** The agent is the main way in, and it
  works through the same tools you click, so there's nothing it can do that
  you can't, and nothing you do that it can't follow.
- **Bring your own everything.** Looks, filters, transitions, components,
  recipes and whole services plug in without touching io's code.
- **Your project is a folder.** Your files stay where they are, organised
  your way. io keeps its own notes and history hidden inside, the way a
  repo keeps `.git`.
- **Nothing happens behind your back.** io never edits on its own. Every
  change is visible and undoable, and you can go back to any step of a task.
- **Local first.** Importing, transcribing and rendering run on your Mac.
  Only the transcript and a few small frames go to the model.

## Bring your own

| Plugin | What it is | Where it lives |
|---|---|---|
| **Looks, filters, effects, transitions** | One Markdown file: how it previews (CSS) and how it exports (an ffmpeg filter) | `~/.io/effects/` for every project, `.io/effects/` for one |
| **Components** | Title cards, lower thirds, end screens, callouts: a template with fields, in your brand | built in, plus `.io/components/` |
| **Recipes** | Your own slash commands, like `/thumbnail` or `/shorts`: a task in Markdown | built in, plus `.io/recipes/` |
| **Services** | MCP servers, as in Claude Code: stock footage, voiceovers, music, background removal, anything with tools | `~/.io/mcp.json` |
| **Sound** | Music and audio from your project, under any video, ducked under speech | your project's Media |
| **Tools** | io's own capabilities (split, trim, zoom, apply a look…), shared by the agent and the app | `src/shared/tools.ts` |

The agent can make plugins too. Ask for *"a VHS look"* and it writes the
file into your library; ask for *"a quote card I can reuse"* and it saves a
component for the project. Sound effects as plugins, text animations and
true crossfades are next.

### A look, in one file

```md
---
name: Sunset
kind: look                 # look | effect | transition
description: Warm, orange evening light
css: sepia(0.3) saturate(1.3) hue-rotate(-12deg)
ffmpeg: colortemperature=temperature=4500,eq=saturation=1.3
---
For golden-hour talking heads.
```

Save it in `~/.io/effects/sunset.md`. It shows up in the Looks tab with a
preview on your own footage, the agent can use it by name, and export
renders it the way it previews. Only safe CSS and pixel-only ffmpeg filters
run, so a shared look can't read your files.

### A service, in one line

```json
{
  "mcpServers": {
    "stock": { "command": "npx", "args": ["-y", "some-stock-footage-mcp"], "env": { "API_KEY": "…" } }
  }
}
```

Add it to `~/.io/mcp.json` and its tools join io's own. What it returns
(clips, pictures, audio) lands in your project, and io reads it like any
other file. The Tools panel in the top bar shows what's connected. A
service runs on your Mac with access to your files, so add only ones you
trust.

## How it works

**The agent edits the project, never the pixels.** A project is a file that
describes the work: which parts of which recordings play, the captions,
looks, layers and sound, and the designs beside them. The canvas plays it
live and only export renders a file. Three versions of a cut cost almost
nothing, every change can be undone, and the agent can only do what io's
tools allow.

**One set of tools, two hands.** Every capability is a tool with a name, a
description and a checked input. The agent is handed all of them, plus the
tools of any service you connect. The timeline's Split, the Looks tab and
the crop call the same tools from a button.

**Context, like Claude Code.** io keeps notes on your channel (who it's
for, how it looks and sounds) that the agent reads before every task, and
changes only when you ask. Chats are kept with the project and pick up
where you left off; checkpoints let you go back to any step of a task.

**A canvas, not a stack of panels.** Videos and designs sit side by side on
pages. Each video has its own player and a timeline with its video, sound,
looks and layers. One bar along the top holds the tools, your media and the
library; the agent is a small *Ask io* pill until you need it.

More in [docs/design.md](docs/design.md) and [docs/brief.md](docs/brief.md).

## Quick start

io is early. Build it from source for now:

```sh
brew install ffmpeg whisper-cpp
npm install
npm run fetch-model   # the speech model, once per machine (about 142 MB)
npm run dev           # open io
```

The agent runs on Claude Opus 5.5 through [OpenRouter](https://openrouter.ai)
with your own key: paste it into io when it asks, and it's kept encrypted on
your Mac. A task on a short recording costs a few cents.

New projects go in `~/Movies/io`, but any folder can be a project: open it
from the projects page.

## The jove family

io belongs to the **jove** family: small, local-first apps for working with
AI agents, sharing one mark and one way of working.

| | |
|---|---|
| [**jove**](https://jove.grandimam.dev) | Your coding agents, on your machine. A local task board for Claude Code, Codex and opencode. |
| **io** | Your creative agent. A plugin-based studio for videos and everything around them. |

io is named for Io, the innermost of Jupiter's large moons and the most
volcanically active world in the solar system: it keeps reshaping its own
surface. The mark, colours and type are in [docs/brand.md](docs/brand.md).

## Who built it

io is built and maintained by **Fauzan**, who works on autonomous software
systems. It started from the same idea as jove: agents are now good enough
to do real work, and what's missing is a place where people stay in charge
of it.

- Website: [grandimam.com](https://grandimam.com)
- X: [@thegrandimam](https://x.com/thegrandimam)
- GitHub: [@grandimam](https://github.com/grandimam)

## Development

You need Node 22 or later, ffmpeg, and whisper.cpp for transcripts (see
[Quick start](#quick-start)). For the agent while developing, you can put
your key in `.env` (ignored by git): `OPENROUTER_API_KEY=sk-or-…`.

```sh
npm run dev                    # the UI on a Vite dev server, inside the Electron window
npm run dev -- ~/Movies/demo   # the same, opening a folder as the project
npm run check                  # typecheck and tests
npm run smoke                  # build, open io hidden and work through a real project
                               # end to end (import, cut, captions, timeline, looks,
                               # designs, pages, projects, export), then quit
EYEOH_SMOKE_AI=1 npm run smoke # the same, plus real agent tasks (uses credits)
npm run dist                   # package for macOS (a DMG per CPU) into dist/release
```

Packaged apps carry their own `ffmpeg`, `ffprobe` and `whisper-cli`. Put them
in `resources/bin/<arch>/` (`arm64` or `x64`) before `npm run dist`; see
[resources/bin/README.md](resources/bin/README.md).

<details>
<summary><b>Repository layout</b></summary>

```
src/main/      the main process: the window, projects, the agent loop, MCP
               services, export
src/preload/   the bridge, the UI's only way to the rest of the app
src/worker/    a separate process for heavy work: import, export, waveforms
src/shared/    the project's schema, the tool registry, the library, components
src/ui/        the React UI: canvas, top bar, timeline, Ask io
resources/bin/ ffmpeg, ffprobe and whisper-cli, bundled per CPU
docs/          the brief, the design and the brand
```

</details>

## License

[MIT](LICENSE)
