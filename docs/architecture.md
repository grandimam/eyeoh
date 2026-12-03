# jove design's architecture: an environment for media, with Claude as the brain

Claude Code works because code comes with an ecosystem an agent can use:
text files it can read and change, compilers, tests, git and diffs. Video
and pictures have none of it. jove design is that ecosystem for media; the
agent (the creator's Claude Code, or a model through OpenRouter) is the
brain, and gets better on its own. What's built around it is the product.

It works like code, except the artifact is a video or a picture: the
creator directs, and jove makes every change (see design.md, "jove makes
every change").

## The stack

```
1 Inputs        recordings, assets (logo, fonts, music), the brand
2 Index         what's read out of each recording, in lanes along its time
3 Program       the edit: project.json, made of primitives
4 Primitives    time operations (core) · audio · looks, effects, transitions · graphics · generators
5 Runtime       the preview and the export, drawing the program the same way
6 Checks        render and measure: safe areas, legibility, loudness, faces covered
7 Targets       YouTube, Shorts, Reels, TikTok, a podcast, a thumbnail, captions, chapters
8 Workflow      brief → plan → make → check → review → approve (recipes)
9 Publish, learn  upload; analytics come back into the channel's memory
```

| Layer | What it's like in code | Today | Doc |
|---|---|---|---|
| 1 Inputs | the repo and its dependencies | recordings and assets in the project folder | design.md |
| 2 Index | what an agent reads and searches | words, shots, pauses, faces, text on screen, black and frozen stretches, loudness; jove's own sections and highlights; analyzers swappable | [media-index.md](media-index.md) |
| 3 Program | source code | project.json: clips, layers, effects, overlays, sounds | [program.md](program.md) |
| 4 Primitives | the standard library and packages | built-in tools; looks and effects as files; components; MCP services; plugins bundling them | [program.md](program.md), "Primitives"; [plugins.md](plugins.md) |
| 5 Runtime | the compiler and the runtime | the stage (preview) and the exporter; colour looks written once and compared; any moment rendered as export draws it | [runtime.md](runtime.md) |
| 6 Checks | tests and linters | shape, length, loudness, cuts in words, safe areas, text over faces, thumbnail legibility; run after each Make, errors fed back | [checks.md](checks.md) |
| 7 Targets | build targets | YouTube, Shorts, Reels, TikTok, thumbnail, with their rules | [targets.md](targets.md) |
| 8 Workflow | plan, code, test, review | pieces, plan from a brief, Make, recipes | design.md |
| 9 Publish, learn | deploy and monitoring | nothing yet: next, once the rest is done | below, "Next: publish and learn" |

## The contracts

Four shapes everything fits, ours and plugins' alike:

- **A lane** (layer 2): what's read out of a recording, as timed items. See
  media-index.md.
- **A primitive** (layers 3–4): something the program can use, with three
  forms that agree: what jove calls (a name, a description, checked
  settings), what the preview draws, and what export renders.
- **A check** (layer 6): renders and measures, and says what's wrong.
- **A target** (layer 7): where a piece is going, with its rules (size,
  length, safe area, loudness, file size, extras).

A **plugin** is a folder holding any of them (looks, graphics, recipes,
analyzers, targets, MCP services) with a manifest, as a Claude Code plugin
bundles skills, commands and servers. jove design's own become the core
plugin. What runs code (analyzers, generators) runs in its own process,
seeing only its inputs and outputs; what draws (looks, graphics) stays
declarative: CSS, HTML without scripts, ffmpeg filters from an allowed set.

## Order

1. ✓ The index as lanes, with faces and `read_index`.
2. ✓ Targets as data.
3. ✓ Rendering a moment, checks, and Make as a loop (make, check, fix).
4. One render plan for the preview and export (the check that they match
   is ✓; runtime.md).
5. ✓ The plugin package (looks, recipes, graphics, analyzers).
6. Publish and learn: set aside for now (below).
7. The rest of the plan: set aside to build later (below, "Later").

## Next: publish and learn

Layer 9, set aside until the layers under it are done. What it is:

- **Publish.** An approved piece goes to its target in one step: on
  YouTube, the video with its title, description, chapters (from the
  sections lane), captions file (from the words) and thumbnail (the
  thumbnail board), scheduled or private first. The creator approves the
  upload, as they approve a piece; jove never publishes on its own.
- **Learn.** After it's out, the numbers come back: where viewers drop off
  (retention against the cut's time, so a drop lands on the moment that
  caused it), the thumbnail's click-through, what was watched next. They
  go into the channel's memory (the notes), which the next plan and Make
  read, as monitoring feeds the next change in code.

What it needs: a Google Cloud project with the YouTube Data API (upload,
captions, thumbnails) and the YouTube Analytics API turned on, and OAuth
credentials for the creator's channel, kept in the Keychain. Other
targets (TikTok, Instagram) have their own APIs and approvals, after
YouTube.

## Later: the rest of the plan

Set aside on 2026-12-03, to build later. Estimates are working time,
tests and the self-check included; about 20–30 hours in all. Each is
described in the doc named.

Quick wins (about 6–10 hours):

| Item | Estimate | Doc |
|---|---|---|
| Blur's preview drifts from its export (6.3 of 255): CSS blur's edges and strength matched to ffmpeg's | 0.5–1 h | runtime.md |
| Video export by target: the platform's preferred size and bitrate in one step | ~1 h | targets.md |
| Comparing plugin looks with an overlay or a pulse (today used without the comparison) | 1–2 h | plugins.md |
| Targets and MCP services in a plugin | 1–2 h | plugins.md |
| A list of installed plugins in Settings (and one turned away shown there) | 1–2 h | plugins.md |
| Installing a plugin from a link | 1–2 h | plugins.md |

Refactors (about 7–11 hours):

| Item | Estimate | Doc |
|---|---|---|
| The generic primitive entry: looks, graphics and audio filters as one kind of entry, each with what it draws copied in (a format change: the first real migration) | 3–5 h | program.md, "Primitives" |
| One render plan for the preview and export, taking over the pairs still kept by hand (blur, overlays, pulses) | 4–6 h | runtime.md |

Lanes (about 6–10 hours):

| Item | Estimate | Doc |
|---|---|---|
| Who's speaking (speakers): a model chosen for its accuracy and download size, packaged | 3–5 h | media-index.md |
| Sounds (music, laughter, applause): the same | 3–5 h | media-index.md |

Decisions needed first, from the creator:

- **Installing from a link**: how a plugin from someone else is trusted
  before it runs (an analyzer is code), for example a confirmation that
  shows what it will run.
- **Testing the lanes**: which real recordings may be used. A synthetic
  voice can't show whether telling speakers apart works, and recordings
  aren't analyzed without asking.

The two refactors touch the most code, so they're where a regression
would hide; the lanes take longest to test properly.
