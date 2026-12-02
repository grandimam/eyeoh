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
| 2 Index | what an agent reads and searches | words, shots and frames, silences, loudness | [media-index.md](media-index.md) |
| 3 Program | source code | project.json: clips, layers, effects, overlays, sounds | [program.md](program.md) |
| 4 Primitives | the standard library and packages | built-in tools; looks and effects as files; components; MCP services; plugins bundling them | [program.md](program.md), "Primitives"; [plugins.md](plugins.md) |
| 5 Runtime | the compiler and the runtime | the stage (preview) and the exporter, kept in step by hand | [runtime.md](runtime.md) |
| 6 Checks | tests and linters | jove looks at designs it made | [checks.md](checks.md) |
| 7 Targets | build targets | YouTube, Shorts, Reels, TikTok, thumbnail, with their rules | [targets.md](targets.md) |
| 8 Workflow | plan, code, test, review | pieces, plan from a brief, Make, recipes | design.md |
| 9 Publish, learn | deploy and monitoring | nothing yet | to write |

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
4. One render plan for the preview and export, and a check that they match.
5. ✓ The plugin package (looks, recipes, graphics, analyzers).
6. Publish and learn.
