# The program: the recipe jove writes

A video board isn't a file of pixels. It's a recipe: which stretches of
which recordings play, in what order, framed how, with which captions,
graphics, sounds and looks. The recordings are never touched. The runtime
follows the recipe to draw the preview and to render the export, as a
compiler turns code into a program ([runtime.md](runtime.md)). The recipe
lives in `project.json` (schema: `src/shared/project.ts`; design.md, "The
project file").

It's half of what jove works from; the other half, what it reads, is the
index ([media-index.md](media-index.md)). The index's lanes say what's *in*
a recording; the program's lanes say what to *make* from it.

## Lanes along the cut

```
cut time   0:00        0:10        0:20        0:30
clips      [A 0:03–0:15][B 1:10–1:22    ][A 0:40–0:48]
camera           [zoom 2×]                              (framing: fill, centred)
captions   [================ on =====================]
graphics   [title card]
on top                   [logo.png]
sound      [~~~~~~~~~~~~ music.m4a, dipped under the voice ~~~~]
look       [================ teal & orange ===========]
```

| Lane | What it says | In project.json |
|---|---|---|
| Clips | which stretch of which recording plays, in order, and how each comes in from the one before | `clips: [{ source, inMs, outMs, transition? }]` |
| Camera | how the recording fills the frame (a crop around a point, or all of it), and zooms over time | `framing`, `zooms` |
| Captions | on or off, their style and where they sit; the words are the recording's, pinned | `captions`, a source's `words` |
| Graphics | titles, lower thirds, end screens: HTML and CSS over the video for a while | `layers` |
| On top | B-roll, picture in picture, split screens | `overlays` |
| Sound | the voice's volume, music under it, sounds at moments, fades | `audio`, `sounds`, `fade` |
| Looks and effects | colour looks, effects for a while, transitions at cuts | `effects` |

A design board (a thumbnail, a post) is simpler: HTML and CSS at a fixed
size, with no time.

## Two clocks

Clips are in the recording's time ("A from 0:03 to 0:15"); everything else
is in the cut's ("the title for the first 3 seconds"). When jove cuts
something out, the clips change and everything after moves with them
(`src/shared/timeline.ts`), so a title stays on the moment it belongs to.

## Who writes it

Nobody types it. jove changes it through tools, each a function that takes
checked settings and leaves the recipe valid (`src/main/ai.ts`, and the
registry in `src/shared/tools.ts`):

| Lane | jove's tools |
|---|---|
| Clips | `cut_words`, `cut`, `restore`, `keep_only`, `split_clip`, `trim_clip`, `move_clip`, `delete_clip`, `cut_range`, `keep_range`, `insert_clip`, `insert_video`, `arrange`, `set_transition` |
| Camera | `set_framing`, `add_zoom`, `remove_zoom`, `make_version` |
| Captions | `set_captions`, `fix_caption_words` |
| Graphics | `add_layer`, `update_layer`, `remove_layer`, `add_component`, `update_component`, `create_design`, `set_design` |
| On top | `add_overlay`, `update_overlay`, `remove_overlay` |
| Sound | `set_audio`, `set_fades`, `add_sound`, `update_sound`, `remove_sound` |
| Looks and effects | `apply_effect`, `remove_effect`, `save_effect` |

It's Claude Code's Edit and Write made specific to video: "cut these words",
not "change line 40". jove never writes ffmpeg commands or JSON. The cost
is that it can only do what tools exist for; primitives and plugins are how
that vocabulary grows. Recipes (slash commands, as Markdown files) combine
tools into workflows without code, and the notes and brand carry standing
wishes, as CLAUDE.md does.

The recipe is saved state, not instructions run again: once made, it's
there until something changes it, and export reads it with no AI involved.

## What the index tells jove goes into the recipe as values

The runtime reads the recipe and the material (recordings, pictures, music,
fonts); never the index. What jove learns from the index it writes down as
plain values: following a face for a 9:16 is camera positions in the
recipe, not "read the faces lane while rendering". So the recipe alone says
what renders: reproducible, checkable, and a better face detector next
month doesn't change a video already approved.

Captions' words too: when a recording's transcript is made, its words are
copied into the recipe once (`.jovio/words/<hash>.json`, named by what's in
it, the source's `words` pointing at it), as a lockfile pins a package.
Captions, jove, the checks and export read those; a better transcriber
later, or the index made again, doesn't change them. A file gone missing
means they're copied again from the index.

## Effects: an entry, with its drawing copied in

A look, effect or transition is defined once, in the library: a Markdown
file with how the preview draws it (CSS) and how export renders it (an
ffmpeg chain) (design.md, "The library"). Using one adds an entry to the
board:

```json
{ "id": "e1", "slug": "dip-black", "name": "Dip to black", "kind": "transition",
  "fromMs": 14650, "toMs": 15350,
  "css": "brightness(1)", "overlay": "#000", "ffmpeg": "eq=brightness=…", "shape": "pulse" }
```

The drawing is copied in, as a lockfile pins a package: if the library's
file changes later, the video still renders as approved.

The library's transitions are effects over a cut (dips, flashes) on one
continuous picture.

## Transitions

A crossfade, wipe or slide blends two clips, so it belongs to the clips
lane: a clip says how it comes in from the one before (`transition: {
kind, durationMs }`, put there by `set_transition`). The blend is centred
on the cut: the outgoing clip plays on past its end for half of it and the
incoming one starts before its start for the other half, using the
recording either side of what was kept. So the cut keeps its length and
everything timed on the board (titles, captions, looks, the camera's path)
stays where it was.

```
board time        ··· A ········|cut|········ B ···
blend                      [====|====]
A plays on past its end         ····>
B starts before its start  <····
```

`src/shared/transitions.ts` works out where each falls (shortened to half
of either clip, so two never overlap, and never before a recording's
start) and how it's drawn at a moment. Export blends with ffmpeg's `xfade`
and `acrossfade`; the stage plays its two video elements together through
the blend, styled as xfade draws (measured: a wipe left uncovers the
incoming clip from the right, a slide moves both by the same amount). A
clip cut in two keeps its transition on its first piece.

## Primitives

Everything the program can use is a primitive. The core stays built in,
since every video needs it: clips, the camera, captions, basic sound.
Everything else becomes one generic entry, "use this primitive with these
settings from here to there":

```json
{ "id": "u3", "use": "core/teal-orange", "version": 2, "params": { "strength": 0.8 },
  "fromMs": 0, "toMs": null, "drawn": { "css": "…", "ffmpeg": "…" } }
```

A primitive has three forms that must agree:

1. what jove calls: a name, a description for it, settings checked against
   a schema;
2. what the preview draws: CSS, HTML, or Web Audio;
3. what export renders: an ffmpeg chain, or HTML drawn to frames.

Kinds: look, effect, transition, graphic (an HTML component with fields),
audio (a filter on the sound), transform (a new board from one: a Short, a
teaser). Generators (pictures, voice, music from connected services) make
files, which then go in as clips, things on top or sounds.

The board keeps what it used, `drawn` above, so a project renders the same
next year, on another Mac, whatever happened to the plugin since.

## Plugins

A plugin is a folder with a manifest and any of: looks, effects and
transitions; graphics; recipes; analyzers (index lanes); targets; MCP
services. jove design's own become the core plugin. What draws stays
declarative (CSS, HTML without scripts, ffmpeg filters from an allowed set),
and a plugin's look or graphic is only usable once it passes the preview
and export comparison (runtime.md). What runs code (analyzers, generators)
runs in its own process. Installed for every project in `~/.jovio/plugins/`,
or for one in `.jovio/plugins/`.

## The format

`project.json` has a `format` number (`PROJECT_FORMAT`). A change to the
schema that an old file can't be read as (a field renamed, moved or made
required) bumps it and adds a step from the format before
(`src/shared/migrate.ts`), so an old project always opens: brought up to
date step by step, its file as it was kept beside it
(`project.format-<n>.json`). A project from a newer jove design isn't
opened at all, rather than read wrong and saved over. A sample file of
every format (`src/shared/fixtures/`) must keep opening, and the current
one must read back exactly as saved, so a change that breaks old files
fails the tests until it comes with its step. A new optional field needs
none of this.

## Next

1. ✓ Camera positions over time (`framing.path`: keyframes in the cut's
   time, eased between, the same in the preview and export): a version in
   another shape follows the main face as it moves (`facePath`), and jove
   can `set_framing` with `follow_face`.
2. ✓ Transitions that blend two clips (crossfade, wipes, slides), centred
   on the cut so its length doesn't change ("Transitions", above).
3. The generic primitive entry; effects, components and audio filters move
   into it.
4. ✓ Captions' words copied into the recipe (pinned once per recording),
   and jove spelling a misheard word as it should be (`fix_caption_words`):
   a board's `captions.fixes`, by recording and word index, applied by the
   one function the stage, export and the captions file lay lines out
   with (`boardCaptionLines`). The transcript keeps what was heard, so word
   indexes don't move; versions made from the board keep its fixes.
5. ✓ Migrations, with the format number, and sample files that must keep
   opening.
