# jove design design

This is the target design. Milestones 0 to 5 are built (import, the stage,
cutting from the script, export, the AI, captions, title and end cards,
design boards, versions in other shapes, zoom on click and export presets);
the roadmap at the end says what's next.

## What jove design is

**Claude Code for YouTube videos and their assets.** A creator's project is a
folder: their recordings, the boards on the canvas (cuts, thumbnails, title
and end cards, Shorts), an assets folder (logos, fonts, music, past
thumbnails, notes) and the notes, what jove design should know about the channel.
jove design's agent works in it the way Claude Code works in a repo: it reads the
notes, explores what it needs, plans, does the work with its tools, checks
what it made, asks when a decision is the creator's, and remembers what it's
told. The canvas is where the results appear and where the creator touches
them up. See [brief.md](brief.md) for who it's for and why.

**What jove design isn't:**

- **Not a pro editor.** No multi-track timeline, keyframe graphs or color
  wheels, at least at first.
- **Not a video generator.** jove design edits footage you bring. Generated footage
  (B-roll, extended shots) may come later as an optional add-on from other
  providers.
- **Not part of jove.** Same maker, same taste, separate product.

## The window: jove's shell

jove design wears jove's interface, as the family shares it: jove's palette
(quiet neutrals, one indigo accent, red for what's cut or failed), Inter,
and its shell. On the left the sidebar: the mark, New video (the start:
what we're making and the recordings), the projects, and at its foot the
AI (its model, or Set up the AI) and the theme; it folds to its icons. The
page floats on the sidebar's grey as a raised panel: its header (the
sidebar's toggle, where you are: Projects › the project › the page, and
Export for the selected board; it moves the window), then the project's
two views, Canvas and Media, with the canvas's tools at their right (the
tools, the zoom, looks, effects, transitions, services, the library). The
main content is the creative work: the canvas, and under it the selected
video's timeline. On the right, jove design's panel: the chat (and a
production's plan and review list) with the box at its foot; it closes to
an Ask jove design button in the header, and ⌘K opens it.

## Tools: jove design's capabilities, and services plugged in

Every capability is a tool the agent knows. The registry (shared/tools.ts)
holds a tool as a name, what it does (for the agent), its checked input and
what it does to a board; the agent is given every one, and the window's
buttons call the same ones (runBoardTool), so anything done by hand the
agent can do, and the other way round. The first tools there edit a
video's clips: split_clip (at a moment of the cut), trim_clip (a clip's
start or end in its recording), move_clip and delete_clip. On the
timeline: a click picks a clip, its edges drag to trim, and Split (S), move
left or right, and Delete (⌫) act on it, each one step to undo. The tools
from before the registry (cut, captions, zooms, designs, the library) are
still given to the agent alongside, and move into it over time.

What jove design doesn't build is a service: an MCP server, as Claude Code uses
them. The creator lists servers in ~/.jovio/mcp.json (Claude Code's shape: a
command to run, or a URL with headers); jove design connects when a task starts
(again when the file changes) and their tools join the agent's list as
mcp__<service>__<tool>. What a tool gives back comes into the project:
text to the agent; pictures, sound and files saved in a folder named after
the service (pictures shown to the agent too), where jove design reads recordings
on its own. The library rail's Tools panel shows what jove design can do: the
connected services, each with its state and tools (Reconnect, Add a
service, which opens the config with a README), and jove design's own tools.

## The library: looks, effects and transitions, added like skills

Filters, effects and transitions shouldn't be rebuilt for each project, or
need code to add. Each is one Markdown file, as Claude Code's skills are:
frontmatter gives its name, kind (look, effect or transition), description,
the CSS that previews it in the window, an optional overlay (a colour or
gradient over the picture), the ffmpeg filter chain that exports it, and
its shape (steady, or a pulse that rises to its middle and falls); the body
says when to use it, for the agent. jove design ships a set (warm, cool, teal &
orange, punchy, faded film, noir, vintage, vignette; blur, black & white,
invert, film grain, glow, mirror; dip to black, dip to white, flash). The
creator's own live in ~/.jovio/effects/, for every project (the folder
button on the library rail opens it, with a README); a project can keep its
own in .jovio/effects/. The agent sees the whole library each task, applies
from it (apply_effect, remove_effect) and, asked for one it hasn't got,
writes the file (save_effect) into the creator's library, then applies it.

Only what's safe runs: CSS filter functions with numbers; overlays of
colours and gradients; ffmpeg filters that only change pixels (no files,
labels or commands). On a board, an effect is kept as it was applied (so
the project exports the same anywhere) with its times in the cut: a look on
the whole video (one replaces another), an effect from the playhead for its
length, a transition centred on the nearest cut. The stage previews each
frame as export renders it (the CSS on the picture, overlays rising and
falling with a pulse); export runs the chains under titles and captions,
each filter on only while it lasts, with {from}, {to}, {mid} and {half} put
in for a pulse's expression.

The library has its own rail on the right of the canvas (tools stay on the
left, as CapCut keeps effects apart): Looks, Effects, Transitions, and the
library folder. A tab opens cards that preview each on the selected
video's picture at the playhead; a click puts it on. The timeline shows
what's on as a lane, each removable.

## jove's design, for creative work

jove design takes jove's web app as it is: its components (shadcn and
Radix, in src/ui/components), its sidebar, page header and tab strip, its
state icons and label pills, its wordmark and mark, its palette (light by
default, .dark for dark). The creative work sits on top, in jove's terms:

- **Pieces are jove's tasks.** A piece is one thing made from a project:
  the main video, a Short, a thumbnail, a design. Its states are jove's:
  planned (a brief, nothing made), making, in review (made, waiting for
  the creator), done (approved). Every board on the canvas has a piece (one
  put on by hand starts as making); one the AI makes is in review when
  it's done. A planned piece is made only when the creator says Make (on
  its frame, in its sheet, or Make all under New piece's arrow); the board
  the AI makes is the piece's. Asking for changes to a piece sends it back
  to making until the AI is done. Pieces live in the project
  (project.json), numbered, the numbers never reused.
- **Pieces live on the canvas**, not on a board or a list of their own: a
  project has a handful (a video, a Short or two, a thumbnail), and the
  canvas already shows each one whole. A board's label ends with its
  piece's state, as jove's state icon (in words too, "In review", when it's
  waiting for the creator, with Approve beside it). A planned piece is an
  empty frame the size of what it'll be, after the boards, where jove will
  make it: its title above, its brief and Make inside. Pieces just planned
  come into view. A click on a state, or on a frame's title, opens the
  piece in a sheet, as jove's task does: its brief, and what can be done
  now (Make, Approve or Ask for changes, Reopen, or Remove a planned one).
- **A project's tabs** are Canvas and Media (the canvas, the timeline,
  jove's chat on the right), and jove's Insights (the pieces by state and
  kind, exports and approvals per day) and Settings (its folder, its
  channel, the danger zone). A project always opens on its Canvas. N opens
  New piece (C, jove's key for it, is Point and ask here): one piece, said
  by hand; its arrow has Plan from a brief (jove plans the pieces; nothing's
  made yet) and Make all planned.
- **Channels are jove's groups.** Every project is in a channel (one not
  put anywhere is in the first, "My channel"); the sidebar lists each with
  its projects under it (jove's #), its row the channel's Overview: its
  activity (what's done, in review, being made; exports and approvals per
  day) and its projects with their pieces by state. New channel makes one;
  a project moves by right-click or in its Settings. Kept in jove design's
  own folder (channels.json).
- **The AI is where jove shows runners**: "Your AI" in the sidebar, its
  model, and the piece it's making.
- **Home** is jove's: the date and a welcome, a setup checklist until
  there's a project, then what's waiting for review (anywhere) and a card
  per channel. Recordings dropped on Home or a channel's Overview get a
  project of their own (copied in).
- **At the sidebar's foot**, as jove's user menu: who's at this Mac, with
  Settings (the AI's model, the OpenRouter key, where projects go, the
  services) and the theme.

New video (a channel's +, Home, a channel's Overview) makes a new, empty
project there and then, open on its canvas. A project jove design made can
be deleted (its row's menu, right-click in the sidebar, or its Settings):
asked first, its folder goes to the Trash. A folder the creator opened as a
project is theirs: it can only be taken off the list.

On the canvas, a video on the page is selected whenever nothing else is
(the last one picked, or the first), so its timeline is always there.

The hidden names stay as they were (each project's .jovio folder, ~/.jovio,
the app's data folder), so nothing moves.

## Moving and editing inside

One click selects; a drag moves the whole item (video or design), selected
or not, wherever it's grabbed. Changing what's inside takes one deliberate
step, a double-click: inside a design, its elements move on their own;
inside a video in another shape than its recording (a 9:16 version), a drag
moves the picture within its crop (also the Crop button on its player
bar). A dashed outline and a note ("Cropping: drag the picture · Esc to
finish", "Editing inside · Esc to finish") say so; Esc or a click away comes
back out.

## The player and the timeline

The selected video carries its own player bar, attached under it: the
shots either side, play, the time and a progress line to click or drag,
captions and sound. The dock is
the cut's timeline, full width, and nothing else: no row of buttons. A
ruler (click to move the playhead, drag to pick a stretch), the video track
(each clip a strip of retro film: its shots' frames between sprocket holes,
the recording named when a cut plays several, fades shaded), what's on top,
the audio track (the waveform of what plays as rounded bars that light up
as they play; the worker reads a recording's peaks once from its working
copy and keeps them beside its index), the sounds, music under it, then
effects, layers and zooms laid out in time. What's on top and the sounds
show only when there are some, or while media is dragged over the
timeline. What has played is lit, what's ahead muted, and the playhead
glows; grab it (its knob on the ruler, or its line on any track) or drag
along the video or audio track to scrub. Everything else is in context:
right-click for what's under the pointer (a clip: split here, delete, move;
a picked stretch: cut it, keep only it, make a Short of it; something on
top: its place, its sound, remove; a sound: louder, quieter, remove;
anywhere: add here, put on top here, add a sound here, make a new video
from it), S splits at the playhead, ⌫ deletes a picked clip, I and O mark
a stretch, and a clip's edges drag to trim. The script stays below, for
cutting by words.

## A production: brief, plan, make, review

The loop jove design is for: give it the recordings and the direction once, it
handles the production, the creator reviews and changes anything.

1. **Brief.** On a new project's home, "What are we making?" (or /produce
   in the ask box): this week's video, a launch, a batch of Shorts, in the
   creator's words.
2. **Plan.** jove design reads the brief, the recordings' transcripts and the
   notes and proposes the deliverables with one forced tool
   (`propose_plan`): each a title and a line for the creator, and the full
   task it will carry out. Nothing is made; the plan shows in the chat as a
   checklist, everything ticked.
3. **Make.** "Make these" runs each ticked deliverable as its own task, in
   order, in the production's chat (so a Short knows the main cut made
   before it), as new boards, changing nothing else. Each shows as it's
   made; Stop stops after the current one.
4. **Review.** The same checklist: what jove design did for each (and its
   actions), Show to select it on the canvas, and "Looks good" to mark it.
   From there the creator changes anything (by hand, or by pointing) and
   exports.

The production is a chat entry, so it's kept with the chat. Making waits
for the creator's say-so: a plan is a proposal, never an edit.

## Point and ask

As Claude Design does for designs: with Point and ask (C, the speech bubble
in the top bar), click something in a video, or drag a box, and a small box
opens right there to say what should change. The board pauses at that
moment. What's under the pointer is found on the stage, topmost first:
what's on top, a layer's element (found inside its frame, not just its
empty full-frame box), the captions, or the picture. On the timeline, the
same tool's click on a clip, something on top or a sound asks about it.
The request goes to the agent with what was pointed at (`point`: its kind,
moment, spot on the frame and on the recording, id, the layer element's
HTML) and, for the picture, that moment of the recording with the spot
ringed, so "make this bigger", "blur this" or "zoom in here" mean exactly
that. The pin pulses while it works; the reply is in the chat.

## Edit, transform, combine, generate

Four things a creator does with videos, each a set of tools that the
timeline and the agent share (shared/tools.ts), so anything done by hand
can be asked for, and the other way round. Everything on the
canvas is a board, and boards relate in three ways: edited, made into a new
board, or put into another one, in sequence or on top.

- **Edit** (one video): split, trim, move and delete clips; cut or keep a
  stretch picked on the ruler (drag on it; I and O mark it at the
  playhead). `cut_range` and `keep_range` work in the cut's time, whatever
  plays there, and everything timed on the board (layers, zooms, effects,
  what's on top, sounds) moves with the clips (shared/timeline.ts).
- **Transform** (a new video from one, beside it, never changing it):
  The timeline's menu makes a stretch a Short (9:16, captions on) or a
  clip, the whole in another shape, or asks jove design for the best Short, a
  teaser or a 60-second cut. `shortOf` makes the board; the agent's
  `make_version` takes from_ms and to_ms for a stretch.
- **Combine**, two ways. *In sequence* (`insert_clip`, `insert_video`): a
  recording, part of one, a picture, another video board (with everything
  on it) or a design goes in at a moment, splitting the clip there.
  *On top* (`add_overlay`): a recording or a picture over the video for a
  while, in a box: full frame (B-roll), a corner (picture in picture, in
  its own shape) or half (a split screen), cropped to fill it, its sound
  off unless turned up. *Sounds* (`add_sound`): an audio file at a moment
  over the voice, a voiceover or a sound effect. The timeline's menu offers
  the project's media to add at the pointer; a drag from Media onto a
  track does the same; on-top and sound chips move by dragging and change
  length by their right edge.
- **Generate**, in the chat: jove design makes what a task needs with the
  services the creator connected (pictures, video, voice, music, sound
  effects; what they make lands in the project folder) and then puts it on
  with the same tools. There's no separate panel for it: the chat is the
  place to ask.

Pictures and designs play as clips and on top by being made into video:
the worker holds the picture for 30 s at 10 fps (`still`, cached in
.jovio/media/stills by the picture, its date and the frame it's fitted to),
and jove design reads it like any recording, so the player, the filmstrip, cuts and
export need nothing new. In sequence a picture is fitted to the board's
recordings' shape over a blurred copy of itself; on top it keeps its own.
Its source keeps the picture's path (`still`), so it goes by the picture's
name and isn't listed among the recordings. A design is drawn as export
draws it, then made into one. Export lays what's on top after the looks
and before titles and captions (each overlay a trimmed input, delayed to
its moment, scaled to cover its box), and mixes its sound and the sounds
into the voice before the loudness.

## Checkpoints

As in Claude Code, each task the agent does keeps a checkpoint after every
action: the boards it had changed or made by then, and the pages
(.jovio/checkpoints/<task>.json, the latest 40 tasks). In the chat, a task's
actions each offer "Back to here", and "before this task" heads the list.
Going back is an edit like any other, so ⌘Z takes it back, and it can go
forward again to a later step. Boards keep where they are on the canvas;
boards made after the step go. If a board changed since, by hand or another
task, it refuses rather than lose that. Checkpoints cover boards and pages,
not files the agent wrote (the notes, package.md).

## Chats kept with the project

As Claude Code keeps sessions, a project keeps its chats: the list the
creator sees in .jovio/chats.json, and each chat's conversation with the
agent in .jovio/chats/<id>.json, without the pictures it looked at (they're
large, and it can look again). Opening a project starts a new chat; the
earlier ones are in History, and picking one carries on where it left off,
so "now make it shorter" still works after jove design was closed. Deleting a chat
deletes its conversation.

## Several recordings in one cut

A board's clips can come from any of the project's recordings, in any
order: the best take of each part, or parts moved around. The agent builds
one with `arrange` (ranges of named recordings), and its cutting tools take
a recording when a board plays several. The player loads each clip's
recording into whichever of its two video elements plays next, so a cut of
takes plays through; preview captions come from each recording's words;
export takes every recording as an input. A board of several recordings
says so in its dock (its script shows its first recording's words).

## Sound and fades

Built in, like cuts and captions, so the AI sets them rather than building
them: the recording's volume (per cent; export can go louder than the
preview), music from the project folder under it (looped to the cut's
length, at its own level, ducked so it dips while someone speaks, by a
sidechain compressor), and fades from and to black at the start and the
end, picture and sound together, over titles and captions too. Export
mixes the voice (cleaned, at its volume) with the music, fades the mix and
then evens its loudness. The preview plays the music in step with the cut
and draws the fades (its ducking is export's). The Sound button in a
video's dock sets them; the AI uses set_audio and set_fades.

## Components

The common pieces are built in (`src/shared/components.ts`), so neither the
creator nor the AI makes them from scratch: a thumbnail (a picture darkened
toward a big headline and a kicker), a title card, a lower third, an end
screen, a callout (arrow, circle or box, with a label), a logo watermark,
and an image whose crop (per cent off each side), fit, brightness,
contrast, saturation, blur, flip, rotation, corners and shadow are fields,
not CSS. Each kind has fields and renders plain HTML with inline styles
inside an `<eyeoh-component>` that keeps its kind and fields, so designs stay
plain HTML for the canvas and export, and a component is found and
re-rendered by its id without a parser (the tag never nests in itself). On
the canvas a component is one piece: a click selects it whole, its insides
aren't layers, the layers list names it ("Thumbnail: Ship faster"), and the
inspector shows its fields (pictures chosen from the folder). Making them
is jove design's: there's no Insert. The creator asks (in the chat, or by
pointing at the spot), and jove design places the component; the creator then
controls it by hand. A video's Layers panel and its timeline list its
layers, and a click opens one: its fields, when it shows and for how
long, or remove it; an image dropped on a design becomes an image
component. The AI adds them with `add_component` (on a
design, or over a video as a layer) and changes them with
`update_component`; it writes HTML itself only for what no component
covers, and when that's something the creator will want again (a style of
title, a recurring layout) it saves it with `save_component` as one of the
project's own: a template with {{field}} and {{brand.*}} placeholders, filled
safely (text escaped, colours checked, jove design's pictures only), kept in
.jovio/components/<kind>.json, and reused from then on.
Every component uses the brand: the notes's Brand section (heading
and body fonts, background, text and accent colours, a logo file), set by
hand or by the AI's `set_brand`.

## Who does the work: Claude Code, or a key

The AI is, by default, the creator's own Claude Code, as jove's runners use
an agent: their login (Claude Code's own, in the Keychain), which jove
design never reads; their plan. It's found on the PATH or where Claude Code
installs itself (~/.local/bin), or CLAUDE_BIN (src/main/claude-code.ts).

Each task runs `claude --print` with stream-json in and out, restricted:
none of Claude Code's own tools (`--tools ""`: no shell, files or web), none
of the creator's settings files or hooks (`--restricted`), no MCP servers
but jove design's (`--strict-mcp-config`), and anything that would ask for
permission refused (`--permission-mode dontAsk`, `--permission-prompts
none`, `--allowedTools mcp__jove`). jove design's tools are served for that
run over MCP (streamable HTTP) on loopback, to the holder of a one-time
token; Claude Code runs the loop, and each tool call edits the open
project's drafts here, as the API's loop does: the canvas shows each change
as it's made, the task's checkpoints are kept, and the whole task undoes in
one step. A chat carries on in its Claude Code session (kept with the
project, `--resume`); one whose session is gone starts afresh. Planning a
production runs once with its one tool and keeps nothing. Stop ends the run.

Or, in Settings, a model through the creator's OpenRouter key. Without one,
the ask box asks for it (with a link to get one); it's checked with
OpenRouter, then kept encrypted by the system (the Keychain on a Mac, via
Electron's safeStorage) in jove design's own folder, and used from then on.
A key in the environment (.env while developing) comes first.

## The agent

Built (`src/main/ai.ts`, a tool loop of up to 50 model calls per task,
through OpenRouter):

- **What it knows, every task:** the notes (first, and it outranks the
  agent's own taste); the project in brief (every board with its size,
  length and page, every recording with its transcript's size, every file in
  the assets folder); what's selected, and in the script or a design, what's
  picked. The selected board's recording's index comes once per chat; others
  it reads with `read_recording`.
- **Exploring:** `read_recording`, `search_footage` (a phrase, or most of its
  words close together, across every transcript), `look_at` (a frame of any
  recording), `look_at_asset` (an image it sees, a text it reads, a video's
  first second).
- **Working:** every editing action takes a board by name (`board`), so one
  task can cut the video, make a version and design a thumbnail; without
  one, the selected board. `use_asset` gives an asset's URL for a design.
- **Checking:** `look_at_board` renders a design as export does (or a video
  board's frame in cut time), so it can fix what doesn't read before it's
  done.
- **Plan:** `plan` sets the checklist the creator sees, updated as it goes.
- **Asking:** `ask_creator` asks a question, with up to five options, and
  waits; the answer comes from the chat (a button, or typed). Stop cancels.
- **Remembering:** `remember` adds a line to the notes's Notes; `write_notes`
  writes it whole. `/init` asks the agent to draft the notes: look at the
  project, ask about what it can't tell, write it.
- While it works the chat shows the plan, its latest actions and any
  question; the finished answer keeps the plan and a list of the actions.
  All its changes, across every board, are one step to undo; a board edited
  by hand meanwhile voids its edit rather than being overwritten.

Options to compare: when one task makes several designs (three thumbnails,
say), they're marked "option 1 of 3" on the canvas with Keep; keeping one
removes the others as one step, which ⌘Z takes back.

Recipes, as Claude Code's slash commands (`src/shared/recipes.ts`): type /
in the ask box for the list, Tab to complete, and anything after the name
fills its $ARGUMENTS. Built in: /init (set up the notes), /tidy (pauses,
fillers, captions, loudness), /thumbnail (three options on the thumbnail
component, checked small), /shorts (the best moments as 9:16 versions),
/package (titles, a description and chapters, written to package.md). A
project keeps its own in .jovio/recipes/<name>.md ("description: …" then the
task); the agent saves one with `save_recipe` when asked, and writes text
files into the folder (Markdown, text, subtitles, CSV, JSON) with
`write_text_file`.

The top bar opens the notes in the creator's editor and the assets folder in
Finder.

## The one rule: the AI edits the project, never the pixels

A project is a file that describes the edit: which parts of which recordings
play, in what order, with which titles, captions and audio settings. The
recordings themselves are never changed.

The AI changes that file through a fixed set of actions (cut this range, add
this title, set these captions). The stage plays the result at once, from
low-resolution copies. Only export renders full-quality video.

Most of jove design's good properties follow from this:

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
| **source** | A recording you opened. jove design never modifies it. |
| **proxy** | A low-resolution, constant-frame-rate copy of a source, for smooth playback and exact cuts. |
| **index** | What jove design knows about a source: the transcript with word timings, shots, silences, loudness, and a description of each shot. |
| **project** | A folder holding the edit (`project.json`), the proxies and the indexes. |
| **board** | Something on the canvas. A **video board** is one cut, with its own timeline: the 16:9 launch cut, a 9:16 teaser. A **design board** is a still image: a thumbnail, a post, an end card. |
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
    },
    {
      "id": "d1",
      "kind": "design",
      "name": "thumbnail",
      "width": 1280,
      "height": 720,
      "html": "<h1>jove</h1>",
      "css": "h1 { font: 700 140px 'Helvetica Neue' }"
    }
  ]
}
```

- A **source** is a recording, referenced by its absolute path and never
  copied or changed. Its id comes from the path, size and modification time,
  so a changed file is a new source.
- Each **video board** is a cut with its own timeline. Opening a video adds a
  board that plays it whole.
- A video board's **framing** says how the recording fills a frame of
  another shape: `fill` crops it around a point, `fit` shows all of it with
  bars. Its **zooms** move in on a point for a while, easing in and out
  (zoom on click). Both are optional in the file, defaulting to a centred
  fill and no zooms.
- A **design board** is HTML and CSS laid out at its own size in pixels.
  Layers on a video board are the same, laid out on the whole output frame
  with a transparent background.
- A clip's `inMs` and `outMs` are times in its **source**. A layer's `atMs` is
  a time in the board's **output**. Clips play one after another; the renderer
  snaps everything to frames.
- Captions come from the transcript of what's left after the cuts, so deleting
  words updates the captions too.
- `format` says which version of the schema a file uses. More board kinds
  (milestone 4) and more tracks can come later without breaking old files.

## How the AI sees a video

Claude reads text, images and PDFs. It doesn't take video or audio, and it
can't generate or edit images (Claude API docs, December 2026). So when you
open a recording, jove design turns it into text plus a few frames:

| Step | Tool | Result |
|---|---|---|
| Proxy | ffmpeg | At most 720p, a constant frame rate, a keyframe every second, H.264 and AAC. Phones and screen recorders often record at a variable rate, which breaks exact cuts; and some formats (ProRes, HEVC with alpha) don't play in the window at all. |
| Transcript | whisper.cpp, on your machine | Every word, with its time |
| Shots | ffmpeg's scene detection on the proxy | Where each shot starts and ends, with one frame each |
| Shot descriptions | Claude, one frame per shot | A sentence or two per shot (later; the frames are already there, and `look_at` covers it for now) |
| Silences and loudness | ffmpeg (`silencedetect`, `ebur128`) | Ranges and levels |

whisper.cpp guesses word times back to back and stretches a sentence across
the pause after it, so a pause seems to fall inside a word, which no one can
cut safely. The pauses come from the audio level and are reliable, so they
win: each run of words that spills into a pause is squeezed, in proportion,
into the speech before it (`src/worker/words.ts`). whisper's raw times stay in
`transcript.json`, and the fit is redone on every load. whisper also tends to
leave out "uh"; "um" mostly survives.

The worker does all of this (`src/worker/importer.ts`). Each step writes its
output only once it succeeds, so an import that's interrupted, or run again,
only does what's missing. Without a speech model or `whisper-cli` the import
still finishes, and says why there's no transcript.

The AI works from that index, and asks for a single frame (`look_at`) when it
needs to see something.

**Cost.** A 640×360 frame is about 300 tokens. A 10-minute recording with about
100 shots costs about 30K tokens to index, around $0.12 on Claude Opus 5.5.
A 1080p frame every second would be about 1.6M tokens and wouldn't fit in one
request, so jove design indexes once and never streams frames to the model.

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

Built (`src/main/ai.ts`):

- **Read:** the recording's index comes with the first request about a board
  (every word as `index start–end text`, the shots, the pauses, loudness), and
  the board's clips and settings with every request and after every action.
  `look_at(at_ms)` returns one frame.
- **Edit a video board:** `cut_words(spans)` and `restore_words(spans)` by
  word index; `cut(ranges)`, `restore(ranges)` and `keep_only(ranges)` in
  milliseconds of the recording; `set_captions(on)`;
  `set_audio(denoise, loudness_lufs)`; `add_layer(at_ms, duration_ms, html,
  css)`, `update_layer(id, …)` and `remove_layer(id)` for title and end cards,
  in the cut's time. The range actions take a list, so cutting 40 pauses is
  one call.
- **Designs:** `create_design(name, size or width and height, html, css)`
  from any board; `set_design(…)` on the selected design board;
  `grab_frame(at_ms)` saves a full-size frame of the recording into the
  project and returns a URL to use in an `<img>` or a CSS `url()`. The
  element selected in a design travels with the request ("make this
  bigger"); asked for options, the AI makes three boards that differ in
  idea. Measured: "make three thumbnail options for this video" took 21
  seconds and $0.07, and gave three distinct directions in the bundled
  fonts.

The AI is offered only the actions that fit the selected board.

- **Shape and camera:** `make_version(aspect, mode, focus)` makes another
  version of the board in 9:16, 1:1, 4:5 or 16:9; `set_framing(mode, focus)`;
  `add_zoom(at_ms, duration_ms, x, y, scale)` and `remove_zoom(id)`, with the
  point as fractions of the recording, found with `look_at`.

Later: `move_clip`, following the cursor in a vertical crop.

Measured: "make a vertical 9:16 version for Reels, and on the original zoom
in on the middle of the screen while I say 'it edits video'" took 9.8 seconds
and $0.044; the zoom started at 4.7 s, a moment before the words at 4.8 s.

Rules:

- jove design checks every action (Zod schemas) before applying it. A bad action
  returns an error to the AI, never a broken project.
- Each action changes a draft of the board, which the stage shows at once.
  When the AI is done, all its actions from one request become one change to
  undo, logged with its reply, what changed and what it cost
  (`−00:06.7 · +cc captions · $0.03`). Stopping, or an error, puts the board
  back. If you edit the board by hand while it works, its edit isn't applied.
- The conversation about each board is remembered for the session, so "now
  tighten it more" works; what's selected in the script and the playhead
  travel with each request.
- "Give me three versions" (later) runs the same request three times in
  parallel, each from the same starting version.
- The model is Claude Opus 5.5, reached through OpenRouter
  (`anthropic/claude-opus-5.5`, `EYEOH_MODEL` to change it). OpenRouter speaks
  Anthropic's Messages API, so jove design uses Anthropic's TypeScript SDK pointed at
  it, in a plain tool loop of at most 16 calls. The actions are local edits
  and the waiting is network, so the loop runs in the main process; frames
  for `look_at` come from the worker. Requests aren't streamed: replies are
  short, and OpenRouter reports each request's cost in the reply.
- Measured: "cut the long pauses and the filler words, and add captions" on a
  13-second recording took 9.5 seconds and cost $0.025, and cut it to 6.7
  seconds.

## The interface

```
┌──────────────┬──────────────────────────────────────────┐
│ chat (a log) │ ▣  canvas: boards side by side           │
│              │ ▣   [launch cut 16:9] [teaser 9:16]      │
│ you          │ ▣   [thumbnail] [end card]               │
│ tighten it   │                                          │
│ jove design        ├──────────┬───────────────────────────────┤
│ −1:36 pauses │ 00:31.4  │ ▢▢▢▢▢▢▢▢ shots                │
│ +cc captions │  ⏮ ▶ ⏭  │ the script: the transcript,   │
│ [ask…]       │          │ cut words struck in lava      │
└──────────────┴──────────┴───────────────────────────────┘
```

- **A canvas of boards.** A project holds several boards: video boards (the
  16:9 cut, a 9:16 cut) and design boards (a thumbnail, an end card, a post),
  each where it was put on an endless canvas, as in Figma. Two fingers pan; a
  pinch or ⌘ and scroll zooms where the pointer is; dragging empty canvas, or
  the Hand (H), pans too; ⇧1 fits everything, ⇧2 the selection, ⌘0 is 100%,
  ⌘+ and ⌘− zoom. A click selects a whole board, and dragging it (or its
  name) moves it, one step to undo. A double-click goes inside a design, to
  its layers, and brings it close; esc comes back out a level at a time.
  New boards, copies and versions find room beside what they came from; a
  file dropped on the canvas lands where it's dropped (an image as a board of
  its own, with no fill behind it). Space stays play and pause, as in a video
  editor, not a pan.
- **The panels follow the selection.** Select a video board and the dock
  below the canvas shows its clock, transport and script: time runs left to
  right, so it gets the width. Select a design board and its panels float on
  the canvas instead (layers at the top left, beside the tools; the inspector
  at the right), and the design grows to fit the room between them, so a
  tall story isn't squeezed by a panel below.
- **The script is the timeline.** The transcript, with each shot's thumbnail,
  is the main way to edit: select words and delete them to cut. Cut words stay
  in the script, struck through in lava, so you can select them and restore
  them; long cut runs will collapse to a line. Caption breaks will show between
  words. A filmstrip and waveform zoom in for frame-exact trims.
- **The chat is a log.** What you asked, and what jove design changed as short
  deltas (`−1:36` pauses and filler, `+cc` captions), each change one version
  you can undo. What you've selected travels with every message.
- **Comments pinned to a moment** ("at 0:42 this drags"), which the AI acts on.
- **One project, two editors.** Your hands and the AI edit the same file, and
  history shows both.

Look and feel: two themes, Paper (light) and Io (dark), Instrument Sans with JetBrains Mono for time and
data, and borders only between regions. See [brand.md](brand.md).

**Built so far** (`src/ui/`): the top bar with Export; the chat, where you ask
the AI and which logs your edits, its changes (with what each request cost)
and exports; the canvas with the tool rail, and a video board for each opened
file that plays its cut, with captions drawn over it when they're on. The
dock has the clock in cut time, play and pause (also on Space), previous and
next shot, captions on and off, the filmstrip, and the script: click a word to play from it; drag
across words, shift-click or double-click to select them; ⌫ cuts them, or
restores them if they're all cut; ⌘Z undoes and ⇧⌘Z redoes. Files open from
the dialog, from the command line (`npm run dev -- demo.mov`,
`jove design demo.mov`), or with Open With on macOS.

Design boards come from the tool rail's New board (thumbnail 1280×720, post
1080×1080, story 1080×1920, end card 1920×1080) or from the AI, and sit on the
canvas beside the video boards, drawn as export draws them. A selected design
grows and can be edited by hand (`src/ui/DesignSurface.tsx`): click an
element to select it, drag to move it (it snaps to the board's edges and
centre and to other elements, with a guide line; Alt drags freely), drag a
handle to resize it (corners keep an image's shape, or anything's with
shift), double-click text to retype it, arrows nudge it (shift for 10 px), ⌫
deletes it. The Text tool adds a text box where you click; the Shape tool
draws a rectangle where you drag. Drop a PNG, JPEG, GIF or WebP on it to place
the image (copied into the project's `media/images/`). Layers, a panel that
folds to its title, list the design's elements, outermost first. The
inspector, at the canvas's right edge, shows the selected element in
sections: text (font, size, weight, line height, letter spacing, colour,
alignment), fill (colour, corner radius, opacity), align to the board, and
arrange (forward, back, duplicate, delete). With nothing selected in the
design, it shows the board: its name, size (or a standard one) and
background. Never the markup: layers are text, images, shapes and groups,
named by their words or what they are, not by tags. The scale the design is shown
at is at the bottom left. ⌘D duplicates the selected element,
or the board when nothing is; ⌘C and ⌘V copy and paste elements, between
designs too. Each hand edit saves as one step to undo. ⌫ with no element
selected removes the design. Export offers PNG, PNG @2x and JPEG.
Layers show over the video on the stage while they're on.

The project is a folder. As a repo is for Claude Code: jove design opens a
folder (Open, New project, or a recent one; `jove design <folder or file>` opens
that folder; with nothing given, the last project), and the creator's files
stay in it, organised however they like. the notes is at the top, exports/
holds what jove design renders, and jove design's own files are hidden in .jovio/ (the
edit, working copies, what it knows about each recording), so reopening a
project picks up where it left off. There's no import: files go in with
Finder, or by dropping them on the window (copied in). jove design watches the
folder and reads every video in it in the background (transcript, shots,
pauses), cached in .jovio/index. Nothing lands on the canvas by itself.
Files (⌘B, or the top bar), hidden until wanted, shows the folder as it is,
with how far each video has been read: drag a file onto the canvas (or
double-click it) to make a board of it, a recording as a video board at its
own shape from the start, an image as a design; drag it into the ask box to
mention it. In the ask box, @ mentions a file with autocomplete, and the
project's name sits there as an identifier. The agent sees the folder's
files, and makes a video board from a recording with new_video_board when a
task needs one. Without a project, jove design offers to open or make one.

The AI, in one place. There's no chat column: the ask bar sits at the
bottom of the canvas and never moves. It knows what's selected and offers
what it could do with that, one click each, each sending a request written
out in full. A video: cut pauses and fillers, add captions, make a
thumbnail, a 9:16 version (less what's already done). Words in its script:
cut these, a title card here, zoom in here. A design: 3 variations, bolder,
cleaner, a story size. A layer inside one, by what it is: text (shorter,
punchier, bigger, try 3 fonts), an image, a shape, a group. Typing works too
("Ask about this text…"); with nothing selected it offers to make
something. ⌘K or / focuses it; the open chat unfolds above it while you ask
and the AI works, and folds away on esc or a click elsewhere; its history
lists the chats. What happened (imports, exports with Show in Finder, undo,
problems) shows as toasts at the top right. The hand tools are for nudges.

The first pass. jove design does the obvious work itself, so you start from a
draft rather than a raw recording. Once a recording is imported, it
tightens pauses longer than 0.7 s (keeping a breath beside each word), cuts
filler words (um, uh), turns captions on and evens the loudness to −14 LUFS:
free, sure, and one step to undo. The top of the video's dock says what it
did ("jove design tidied this"), each item a switch to take it back or do it
again, read off the board so undo shows there too. It runs once, and only
on a board still as it was imported. What costs a request (thumbnails, a
short) the ask bar offers rather than does.

Pages and chats. A project has pages, as in Figma: the pill at the top left
of the canvas shows the page you're on, and its menu switches pages, makes,
renames (double-click, or the pencil) and removes them (the boards move to
the page before), and moves the selected board to another. Opening a
recording gives it a page named after it; new boards go on the page you're
on, versions beside their original; the AI files designs onto a page by name
("three thumbnails on a new page called Thumbnails"), and the canvas follows.
Pages are in `project.json` and changes to them undo like any other. The chat
is separate conversations, as in Claude: the bar's history lists them,
newest first, and New chat starts another. Each has its own memory with the
AI (it's told about a recording the first time a chat touches it) and its
own log, where what you do by hand while it's open is noted too. A chat is
named after the first thing you do in it. Chats last for the session for now.

How hand edits are kept: a moved element gets the CSS `translate` property,
which leaves the design's own layout and transforms alone; restyling writes
inline styles; text is edited in place. Elements are named by their path, the
indexes of element children from `<body>` ("0.2.1"), the same in the frame
and in a parsed copy for the layers list.

Versions and zooms: with a video board selected, New board also offers its
versions (vertical 9:16, square 1:1, portrait 4:5, wide 16:9), which sit beside
it on the canvas, drawn in their own shape. A version in another shape has
fill and fit in the dock, and in fill you drag the video to move the crop. The
tool rail's zoom tool adds a zoom where you click, at the playhead (2× for two
seconds); the dock lists them, to jump to or remove. ⌫ removes a selected
version. Export offers presets: full size, 1080p and 720p (when smaller), and
a small file.

How a cut is made (`src/shared/edit.ts`): deleting words cuts from the start
of the first to the end of the last, plus up to 200 ms of the pause on each
side but never more than half of it, so the words around the cut stay whole
and the speech keeps its rhythm. A piece shorter than 50 ms left between two
cuts is dropped. Every edit is saved to `project.json` at once.

## Architecture

jove design is an Electron app, written in TypeScript throughout. It follows jove's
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
  opened and what jove design made from them in the project folder.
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
- **What goes over the video: drawn by jove design's own Chromium.** Captions are
  drawn on a canvas by one function (`src/ui/caption-draw.ts`): over the video
  on the stage, and for export in a hidden window (`render.html`), which draws
  every state of every line (each line once per word, with that word lit) as
  a transparent PNG strip. ffmpeg lays the strips over the bottom of the
  frame from an ffconcat list of how long each shows. The same drawing code on
  both sides means what plays in jove design is what's in the file, and it needs
  nothing from ffmpeg but `overlay` (Homebrew's ffmpeg has no `drawtext` or
  `subtitles`). For a 10-minute recording that's about 1,500 strips, roughly
  10 to 15 seconds before the encode starts.
- **The camera** (`src/shared/camera.ts`) is which part of the recording a
  board shows at each moment: a rect from its framing and zooms, eased with
  smoothstep. The stage moves the video under it every frame; export gives
  ffmpeg the same rect as expressions of time, and a test checks the two agree
  frame by frame. A still crop is ffmpeg's `crop`; zooms go through
  `perspective`, which maps the moving rect onto the whole frame at sub-pixel
  precision every frame, smoother than `zoompan`. With a camera the clips stay
  at the recording's size until it has picked its part.
- **Export presets** (`src/shared/presets.ts`) scale the file at the very end,
  after the captions and layers are drawn at the board's own size, so they
  keep their places: full size (x264 quality 19), 1080p, 720p, and a small
  file (720p at 27).
- **Fonts for designs** (`src/shared/fonts.ts`): Inter, Instrument Sans,
  Space Grotesk, Bricolage Grotesque, Archivo Black, Fraunces, Playfair
  Display, JetBrains Mono and Caveat, all under the SIL Open Font License,
  bundled from Fontsource (`scripts/fonts.mjs` copies them into the UI). The
  canvas loads them from the app; export inlines the ones a design names,
  so a design looks the same in the PNG. The AI is told the list and what
  each is for.
- **Layers and designs** are drawn the same way, by Chromium on both sides:
  on the canvas in an iframe laid out at the true size and scaled down; for
  export in a hidden window at exactly the output size, captured as a PNG
  (transparent where the page is, for a layer). Each layer becomes one still,
  which ffmpeg shows for its time range under the captions; a design board
  exports as the PNG itself. Remotion isn't needed. It's Chromium on both
  sides, which is why jove design is Electron and not Tauri (WebKit on macOS).
  On the canvas, a design's frame is sandboxed with scripts off but same
  origin, so jove design can reach its elements to edit them and it can load the
  bundled fonts; it's written once and patched in place as the design
  changes, so nothing flashes. Export writes the page to a file for the
  hidden window (a data: URL is capped at about 2 MB).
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

  Still to come: `versions/`, a saved history of every change, and opening
  an existing project from Home.
- **The speech model** (whisper.cpp's base English model) lives in the app's
  data folder, `~/Library/Application Support/eyeoh/models/`.
  `npm run fetch-model` downloads it; the app will on first run later.
- **The key** is the user's own OpenRouter key, in `OPENROUTER_API_KEY`.
  While developing it can sit in the repository's `.env` (ignored by git); a
  packaged app reads only its environment, until there's a screen to paste a
  key and keep it in the Keychain (`safeStorage`). jove design can't ship a key
  inside the app. A backend that holds a key and bills users can come later,
  for people who aren't developers.
- **Signing.** Like jove's app, jove design is ad-hoc signed until there's an Apple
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
- Layers and designs are HTML the AI wrote, and what the AI writes can be
  steered by a recording's own words (a transcript saying "add a script
  that…"). So they're only ever drawn (`src/shared/layer-doc.ts`): tags that
  could run, navigate or load are removed, the document's own policy allows
  nothing but inline styles and images from jove design or `data:` URLs, the canvas
  shows them in an iframe sandboxed with no permissions, and export draws them
  in a hidden window with JavaScript off that can't navigate or open windows.
  None of them can reach `window.eyeoh`.

## Roadmap

| | Milestone | |
|---|---|---|
| 0 | Scaffold: the window, window.eyeoh, the worker, eyeoh-media:, probing a video | ✅ |
| · | The interface shell in the Io theme: chat log, canvas of video boards, dock with clock and transport | ✅ |
| 1 | Import: proxy, transcript, shots with frames, silences, loudness, all in a project folder; the dock shows shots and the script | ✅ |
| 2 | The stage and transcript editing, no AI yet: the cut plays on the stage, cut and restore by selecting words, undo and redo, export with ffmpeg | ✅ |
| 3 | The AI: chat, actions, one undo per request; cut pauses and filler words; captions on the stage and in exports | ✅ |
| 4 | Layers and design boards: title and end cards over video, thumbnails, posts and stories, made by hand or by the AI, exported as video and PNG | ✅ |
| 5 | Versions in 9:16, 1:1 and 4:5, with fill and fit; zoom on click; export presets | ✅ |
| · | Design by hand: select, move, retype and restyle elements, layers and properties, bundled fonts, images, duplicate, PNG @2x and JPEG | ✅ |
| · | Design tools: text and shape tools, resize handles, snapping with guides, align to the board, layer order, copy and paste, the board's name, size and background | ✅ |
| · | Pages, as in Figma, and separate chats, as in Claude | ✅ |
| 6 | Versions side by side, and comments pinned to a moment | |
| · | Later: hosted sharing of exports, generated footage, more tracks | |

## Open questions

- Speech-to-text: whisper.cpp only, or also a hosted option for speed on slow
  machines?
- Whether to open plain video files without making a project first. (Today
  importing always does.)
- Downloading the speech model from the app on first run, with progress.
- Pasting the OpenRouter key in the app, kept in the Keychain, so a packaged
  app can use the AI.
- `versions/`: a saved history of every change, beside undo.
- Cutting without a transcript: recordings with no speech can only be cut by
  the AI (milestone 3) for now. A trim on the filmstrip would help.
