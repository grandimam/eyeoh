# The media index

The index is what jove writes down about a recording, once, when it comes
in: the words and when they're said, where the shots change, where the
faces are, who's speaking, what's on screen. With it, jove answers "where
do I talk about pricing?" or "keep my face in the 9:16" without watching
the video.

It's half of what jove works from. The recording is the raw material,
never changed; the index makes it readable. (The other half, the edit jove
writes, is the program: design.md, "The project file". The whole stack is
in [architecture.md](architecture.md).)

## Why

Claude Code can search a codebase because code is text: it greps, and goes
to line 240. A video isn't text, and a model can't watch one: it reads
text and pictures, not video or sound, and a frame every second of a
ten-minute video wouldn't fit in a request (design.md, "How the AI sees a
video"). So jove turns each recording into text and numbers, each tied to
a moment, once, and reads that.

## Lanes

The index is a set of **lanes** along the recording's time, one lane per
kind of thing:

```
time      0:00          0:30          1:00          1:30
shots     [ shot 1    ][ shot 2               ][ shot 3     ]
words     "Hey everyone, welcome back…"   "so, pricing…"
speaker   [ you                               ][ guest      ]
faces     [ centre    ][ left                 ][ two faces  ]
sound     [ speech    ] laugh [ speech        ][ music      ]
```

Read down a column and that's the moment: at 1:32, the guest is speaking,
two faces, music, shot 3.

A lane is either:

- **a fact**: measured by a tool, the same every time (the words, where a
  face is, how loud). Made once, trusted.
- **a judgement**: the model's opinion (which moment is the best, where a
  section starts, which take is better). Cheap to redo, and the creator can
  disagree.

Times are in the recording's own milliseconds. A board's clips map those
onto the cut (design.md, "The project file"), so one index serves every
board that plays the recording.

## How it's made

A background worker (`src/worker/importer.ts`) runs a chain of small
programs over each recording when it lands in the project folder. Each
reads the recording, or a cheap copy of it, and writes one lane:

```
recording ─▶ working copy (720p) ─▶ picture lanes: shots → frames, faces, text on screen
         └─▶ audio (16 kHz mono) ─▶ sound lanes: words, silences, loudness, speakers, sounds
                                         │
             both ─────────────────────────▶ judgement lanes: sections, highlights, retakes
```

1. **Cheap copies first.** ffmpeg makes the working copy (at most 720p, a
   constant frame rate, a keyframe every second) and a 16 kHz mono audio
   file. Every lane reads these, never the original.
2. **Each lane** comes from a tool, its output read and saved as timed
   items.
3. **Saved, once.** Each lane is a file in the recording's folder in the
   index; reopening a project reads them and runs nothing.

The board plays as soon as the working copy exists. Lanes fill in behind
it, the quick ones first, and Media shows how far each recording has got.

## The lanes

| Lane | Kind | How | Tool | State |
|---|---|---|---|---|
| Words | fact | A speech model writes each word with its start and end; the times are then fitted to the pauses (`src/worker/words.ts`) | whisper.cpp | built |
| Shots | fact | Each frame against the one before; a big change starts a shot | ffmpeg (scene score) | built |
| Frames | fact | One picture from each shot, half a second in | ffmpeg | built |
| Silences | fact | Quieter than −35 dB for half a second or more | ffmpeg `silencedetect` | built |
| Loudness | fact | Integrated loudness, as YouTube measures it | ffmpeg `ebur128` | built (one number) |
| Waveform | fact | A peak every 20 ms | ffmpeg | built (nothing reads it now) |
| Loudness (a second each) | fact | Momentary loudness through each second, averaged; silence left out | ffmpeg `ebur128` (`loudness/ffmpeg`) | built |
| Picture: black, frozen | fact | Stretches that are black, or don't change for a second or more | ffmpeg `blackdetect`, `freezedetect` (`picture/ffmpeg`) | built |
| Clipping, dark frames, shake | fact | Samples at full scale; low brightness; motion | ffmpeg `astats`, `signalstats`, `vidstabdetect` | planned |
| Faces | fact | A few frames a second; faces found in each; joined into stretches ("centre, 0:00–0:28"), each face followed across them | Apple Vision (`faces/vision`) | built |
| Text on screen | fact | A frame a second, its text read; the same words in the same place joined into one stretch | Apple Vision (`text/vision`, `jove-text`) | built |
| Speakers | fact | Speech turns found; each turn a voice fingerprint; alike ones grouped as one person | candidate: sherpa-onnx | planned |
| Sounds | fact | Each second labelled: speech, laughter, applause, music, noise | candidate: YAMNet | planned |
| Retakes, false starts | judgement | Sentences said again nearly word for word; the model marks the better take | jove, saved with `save_lane` | built (as jove's judgement) |
| Sections | judgement | jove reads the words and marks where topics change, with a title each | jove, saved with `save_lane` | built (as jove's judgement) |
| Highlights | judgement | jove scores moments: a hook, a punchline, a strong claim | jove, saved with `save_lane` | built (as jove's judgement) |
| Shot descriptions | judgement | The model looks at each shot's frame and writes a line | the model | planned |

Notes on the planned ones:

- **Faces.** Two to five frames a second is enough for talking heads;
  detections a frame apart are joined into stretches, and a stretch ends
  where a face moves more than a little or disappears. Each face keeps an
  id across the recording (and, later, across recordings, matched on the
  Mac, never uploaded), so "the guest" means the same person throughout.
  Used by Shorts reframing (keep the face in the 9:16), caption and title
  placement (keep off faces), and thumbnails (pick a good expression).
- **Speakers.** Lets jove cut to whoever's talking, colour captions per
  person, and find "where the guest talks about X".
- **Retakes.** The biggest time saver in editing: "let me say that again",
  or the same line twice, and the later take is usually the good one.
- **Judgements run when a task needs them**, not on import: they cost a
  request. Once made they're saved like any lane.

## The files

Each recording's index is a folder, `.jovio/index/<source id>/`, beside its
working copy at `.jovio/media/<source id>.mp4`. Today:

| File | What |
|---|---|
| `transcript.json` | `{ format, status, note?, words: [{ text, startMs, endMs }] }`, whisper's own times |
| `shots.json`, `frames/` | `{ format, shots: [{ startMs, endMs, frame }] }`, a JPEG per shot |
| `analysis.json` | `{ format, silences: [{ startMs, endMs }], loudnessLufs }` |
| `peaks.bin` | the waveform, a byte every 20 ms |

New lanes are one file each, `<lane>.json`, all in one shape:

```json
{
  "format": 1,
  "lane": "faces",
  "version": 1,
  "kind": "fact",
  "made": { "by": "vision-faces", "at": "2026-12-03T10:00:00Z" },
  "items": [
    { "startMs": 0,     "endMs": 28400, "ref": "face1", "box": { "x": 0.42, "y": 0.18, "w": 0.2,  "h": 0.36 } },
    { "startMs": 28400, "endMs": 61000, "ref": "face1", "box": { "x": 0.15, "y": 0.2,  "w": 0.18, "h": 0.33 } }
  ]
}
```

An item has a start and an end, and whatever its lane measures: `label`
(a word, a sound, a section's title), `value` (a score, a level), `box`
(a place in the frame, as fractions), `ref` (which face or speaker). The
files there today stay as they are and are read into the same shape, so
nothing has to be imported again.

## Versions

Each lane records the version of what made it. Improve the face detector,
raise its version, and only the faces lane is made again, in the
background. A judgement records the model and the facts it read; when
those facts change (a lane made again), it's marked stale and made again
the next time it's needed.

## Analyzers: adapters, swappable

An **analyzer** is the program that fills one lane. Each is an adapter
behind one contract (`src/worker/analyzers/index.ts`), so the part that
fills a lane can be changed without touching anything else:

```ts
interface Analyzer {
  id: string           // "faces/vision": its lane, then which adapter
  lane: string         // "faces"
  version: number      // raised when what it finds changes
  kind: "fact" | "judgement"
  needs: string[]      // "video", or other lanes, made first
  available(input): boolean          // is its tool here to run
  run(input): Promise<LaneItem[]>    // given the working copy, its length, the lanes so far
}
```

The runner writes each lane as `<lane>.json`, with `made.by` set to the
analyzer's id, and keeps it: a lane is made again only when the analyzer
filling it changes (another id) or its version does. An analyzer that
fails is skipped, and the import goes on without its lane; one that can't
run here (its tool missing) leaves the lane as it was.

**Built in** (`BUILT_IN`, in the order a lane prefers them):

| Adapter | Lane | What |
|---|---|---|
| `picture/ffmpeg` | picture | ffmpeg's `blackdetect` and `freezedetect` (`src/worker/analyzers/ffmpeg-lanes.ts`) |
| `loudness/ffmpeg` | loudness | ffmpeg's `ebur128`, a second each |
| `faces/vision` | faces | `jove-faces` (`native/faces/main.swift`, Apple's Vision), joined by `joinFaces` (`src/worker/faces.ts`). Built into `resources/bin/<arch>/` by `scripts/native.mjs`, macOS only |
| `text/vision` | text | `jove-text` (`native/text/main.swift`, Vision's text recognition, a frame a second), joined by `joinText` (`src/worker/text.ts`); macOS only |

Another face detector (MediaPipe, an ONNX model) is one more adapter for
the same lane: it gives `joinFaces` the faces it saw in each frame, and
everything that reads the lane works as before.

**Choosing**, for every project, in `~/.jovio/analyzers.json` (read by the
main process and passed with each import; `EYEOH_ANALYZERS_FILE` points
elsewhere):

```json
{
  "faces": "vision",
  "speakers": { "command": "/usr/local/bin/my-speakers", "version": 1 },
  "sounds": false
}
```

A lane named takes that adapter: a built-in one by name, or a program of
your own; `false` turns it off. A lane not named gets the first built-in
adapter that can run here.

**Your own program** (or a plugin's) follows the lane protocol
(`src/worker/analyzers/command.ts`). It's run as

```
<command> [args…] --lane <lane> --video <working copy> --duration <ms> --out <file>
```

and writes `{ "items": [...] }` (or the array) to `--out`, each item with
`startMs` and `endMs` and whatever its lane measures (`label`, `value`,
`box`, `ref`); anything else is dropped. Progress can go to stderr as
`progress 0.42` lines. Its name is part of who made the lane, so pointing
the choice at another program makes the lane again. It runs in its own
process and sees only what it's handed.

## Running them

- Working copy and audio first, then the quick ffmpeg lanes, then the
  models (whisper, Vision, the sound models), one heavy model at a time so
  the Mac stays usable. Exporting goes first; analyzers wait for it.
- Interrupted, a lane starts again: files are written whole, when done.
- Judgements wait for a task that needs them.

## How jove reads it

Today the agent has `read_recording` (length, shots, pauses and the
transcript, a word per line), `search_footage` (a phrase across every
transcript) and `look_at` (a frame). The first time a chat touches a
recording, its transcript goes into jove's message.

Now:

- **`read_index(recording, from_ms, to_ms, lanes?)`** ✓: every lane's items
  in that stretch, compact, one line each. "What's going on from 0:58 to
  1:20?"
- **The faces, summed up** ✓, in what jove reads about a recording: each
  face, how much of it they're in, and where they mostly are.

Next:

- **`search_index(query, lanes?)`** ✓: across what's said, what's on
  screen, and the lanes jove saved (section titles, highlights).
- **`save_lane(recording, lane, items)`** ✓: jove keeps what it worked out
  (sections, highlights, retakes) as a judgement lane, read back by later
  tasks and chats; the measured lanes can't be written.
- **A summary, not everything**, the first time a chat touches a
  recording: its length, its lanes (how many speakers, faces, sections),
  and the words; the rest on request, to keep requests small.

jove's tools read the index too, not just the agent: Shorts reframing reads
faces, caption placement reads faces and text on screen, `cut_words` reads
words, and checks (layer 6) read faces to say a title covers one.

## Tools, and where they run

Everything but the judgements runs on the Mac, in the background: free per
use, and nothing leaves the machine.

- **ffmpeg and whisper.cpp** ship with jove design today; the speech model
  downloads on first use.
- **Apple Vision** (faces, text on screen) through a small helper
  program, written in Swift, built and signed with the app. Mac only;
  elsewhere an ONNX model would stand in.
- **The sound models** (speakers, sounds) download on first use, as the
  speech model does. Both are candidates to try, not decided.
- **The judgements** go to the creator's model (Claude Code, or OpenRouter)
  as text and a few frames, cost a request, and are saved.

## Rollout

1. ✓ The lane format, existing files read into it, and `read_index`.
2. ✓ Faces, through the Vision adapter; a version in another shape keeps
   the main face in frame (`make_version` with no focus given). Caption
   placement next.
3. ✓ The quality lanes (ffmpeg): loudness a second each, black and frozen
   stretches (clipping next).
4. Speakers, and retakes.
5. ✓ Text on screen.
6. Sounds.
7. ✓ The judgement lanes, as jove's own (`save_lane`): sections,
   highlights, retakes; shot descriptions next.
8. ✓ Analyzers from your own programs (the lane protocol); plugins next.

## Open questions

- How many frames a second faces need, and following a face across a cut.
- Matching faces across recordings: useful ("the guest"), and private, so
  only ever on the Mac.
- Speakers without Python: how good sherpa-onnx's models are, and how big
  the download.
- How much of the index goes into jove's first message, and how much it
  asks for.
- When the creator disagrees with a judgement ("that's not the best
  moment"): kept as a correction the next judgement reads.
- A screen recording's cursor isn't in the video: found by looking, or read
  from the recorder when it writes it down.
