# Plugins

A plugin is a folder that adds to what jove design can do, as Claude
Code's plugins bundle skills, commands and servers (`src/main/plugins.ts`).
It's the package of [architecture.md](architecture.md)'s primitives: one
folder, any of the kinds below, each read by the code that reads that kind
anywhere else, so a plugin's look is a look like any other.

## Where

- For every project: `~/.jovio/plugins/<name>/`
- For one project: `.jovio/plugins/<name>/` in its folder

A project's plugin replaces the creator's of the same name.

## What's in one

```
retro-pack/
├─ plugin.json          { "name": "Retro pack", "version": "1.2.0", "description": "Looks from the 80s",
│                         "analyzers": { "speakers": { "command": "bin/speakers", "version": 1 } } }
├─ effects/neon.md      looks, effects and transitions (design.md, "The library")
├─ recipes/promo.md     slash commands: /promo (src/shared/recipes.ts)
├─ components/badge.json  graphics with fields (design.md, "Components")
└─ bin/speakers         an analyzer's program (media-index.md, "Analyzers")
```

| Kind | Read with | Order |
|---|---|---|
| Looks, effects, transitions | the library's reader; origin `plugin` | jove's own, then plugins', then the creator's library, then the project's: a later one of the same name wins |
| Recipes | the recipes' reader | jove's own, then plugins', then the project's |
| Graphics (components) | registered with the project's own | plugins', then the project's |
| Analyzers | the lane protocol (`src/worker/analyzers/command.ts`) | a plugin's lane is used unless `~/.jovio/analyzers.json` says otherwise |

## Safety

- What draws stays declarative: CSS, HTML without scripts, ffmpeg filters
  from the allowed set, checked as the library's are.
- An analyzer's command must be inside the plugin's folder; it runs in its
  own process, handed the working copy and its length, and writes its lane.

## Next

- Targets and MCP services in a plugin.
- ✓ A plugin's look usable only once its preview and export agree: one
  that brings its own ffmpeg chain is compared on a test frame when the
  app starts or a project opens (`src/main/compare.ts`), and jove doesn't
  see it unless it's within 8 of 255 (a look made from its CSS agrees by
  construction). Graphics are HTML drawn by the same renderer both ways,
  so they agree already. Still to do: comparing looks with an overlay or a
  pulse. One turned away is in the log, and jove is told it and why, so
  it can say so when asked for it.
- Installing one from a link, and a page listing them in Settings.
