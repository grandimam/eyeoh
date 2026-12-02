# Checks: how jove knows its work is right

Code is verified on a ladder, from cheap and certain to slow and human:
types, the build, linters, tests, snapshots, review, monitoring. Media gets
the same ladder; jove climbs it before it says it's done, as Claude Code
runs the tests.

| In code | For a video | Today |
|---|---|---|
| Types, compiler errors | Every tool's settings are checked, and `project.json` against its schema: a clip past its recording's end, two layers with one id, can't be written | ✓ |
| It builds | It renders: export finishes, the preview plays, every file and font it uses is there | partly: failures show at export |
| Linters | Rules on the recipe and the index, without rendering: a cut inside a word, a title over a face, text outside the target's safe area, a Short too long for its target, captions under a lower third | to build |
| Tests | Render, then measure: loudness against the target, black or frozen frames, silence at the start, the thumbnail shrunk to the size YouTube shows it and its title read back, faces found on rendered frames against where text is | to build |
| Snapshots | The same frame from the preview and from export, compared; reference renders of each built-in look and graphic (runtime.md) | to build (the self-check does some) |
| Review | jove looks at its render ("does the thumbnail read at a glance? is there a hook in the first 3 seconds?"), then the creator: In review, Approve | partly: jove looks at designs; pieces have review |
| Monitoring | After publishing: where viewers drop off, the thumbnail's click-through, fed back into the next video | later (architecture.md, layer 9) |

## Three tiers

A test can say a function is correct; nothing can say a video is good. So:

- **Hard rules**: measurable and objective (loudness, safe areas,
  legibility, black frames, length limits). They can block.
- **Soft rules**: heuristics (pacing, how soon the hook comes, how dense
  the captions are). They warn.
- **Taste**: jove's eye, then the creator's, and over time the analytics.

The creator's own rules are checks too, as a project has its lint config:
"my brand font only", "logo bottom-right", "captions in yellow", from the
notes and the brand. jove can't drift from the channel's style without
being told.

## A check

```ts
interface Check {
  id: string                         // "text-over-face"
  tier: "hard" | "soft"
  on: "video" | "design"
  run(input: { board; plan; index; target; render }): Promise<Finding[]>
}

interface Finding {
  check: string
  severity: "error" | "warning"
  board: string
  at?: { fromMs: number; toMs: number }   // in the cut
  box?: { x: number; y: number; w: number; h: number }
  message: string                          // "“Title” covers a face"
  fix?: string                             // "move or shrink the layer"
}
```

A finding says where, so jove can act on it, and the review can show it.

## The loop

1. jove makes the change.
2. The quick checks run on their own after every task: the linter-like
   ones, loudness, black frames. They're cheap and certain.
3. Findings go back to jove, which fixes them and checks again, a few
   rounds at most:

   ```
   error   "Title" covers a face, 0:02–0:05 (top centre)   → move or shrink the layer
   warning cut at 1:14 lands inside "pricing"              → move the cut to the pause
   ```
4. Errors block "done"; warnings go to the review, beside Approve.
5. What measuring can't decide, jove's look and the creator's review do.

jove also has `run_checks(board, target)`, to check as it goes.

## The first checks

1. Export loudness against the target (ebur128 on the render).
2. Text inside the target's safe area (layer geometry against the target).
3. Cuts inside a word (clip edges against the words lane).
4. The thumbnail legible small: drawn at the size YouTube shows it, its text
   read back, its contrast measured.
5. Black or frozen frames (blackdetect, freezedetect on the render), and
   length against the target.
6. Text over faces, once the faces lane exists (media-index.md).

They need the faces lane, a moment rendered through export
([runtime.md](runtime.md)), and targets (architecture.md, layer 7).
