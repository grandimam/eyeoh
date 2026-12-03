# Checks: how jove knows its work is right

Code is verified on a ladder, from cheap and certain to slow and human:
types, the build, linters, tests, snapshots, review, monitoring. Media gets
the same ladder; jove climbs it before it says it's done, as Claude Code
runs the tests.

| In code | For a video | Today |
|---|---|---|
| Types, compiler errors | Every tool's settings are checked, and `project.json` against its schema: a clip past its recording's end, two layers with one id, can't be written | ✓ |
| It builds | It renders: export finishes, the preview plays, every file and font it uses is there | partly: failures show at export |
| Linters | Rules on the recipe and the index, without rendering: a cut inside a word, a board in the wrong shape or too long for its target, captions or text in what the platform covers, text over faces, a thumbnail's type too small to read, loudness against the target | ✓ (`src/shared/checks.ts`; text measured where it's drawn, `src/main/checks.ts`) |
| Tests | Render, then measure: a moment rendered through export's own pipeline (✓, what jove looks at); the thumbnail's words read back by Vision full size and at the feed's size (✓); black or frozen stretches the cut plays (✓, from the picture lane); next, the export's own loudness | partly |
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

jove also has `run_checks(board)`, to check as it goes. Built: findings go
back to jove when it finishes, in the same task (and with Claude Code, the
same session), up to two rounds; what's left shows under its reply.

## The checks

Built (`src/shared/checks.ts`, run by `src/main/checks.ts`):

| Check | Severity | What |
|---|---|---|
| `shape` | error | a board set for a target it isn't the shape of |
| `length` | error (hard rule) or warning (soft) | longer than its target takes |
| `loudness` | warning | more than 2 LU from what its platform evens to (the board's setting, or as recorded) |
| `cut-in-word` | warning | a clip's edge inside a word (the words lane) |
| `captions-covered` | warning | captions in the bottom the platform covers |
| `safe-area` | warning | a layer's or a design's text reaching into what the platform covers (text measured where it's drawn, `measureHtml`) |
| `text-over-face` | warning | a layer's text over a face while it shows (the faces lane, seen through the board's camera) |
| `thumbnail-legible`, `thumbnail-words` | warning | type smaller than 9 px where YouTube shows a thumbnail 168 px wide; more than eight words |
| `thumbnail-unreadable` | warning | words Vision reads full size but not at 168 px wide (fewer than three in four), or big words it can't read even full size (lost in what's behind them); the design drawn and scaled down as the feed does, then read by `jove-text` (macOS only) |
| `black-picture`, `frozen-picture` | warning | a stretch the cut plays where the recording is black for half a second or more, or frozen for a second and a half while a face is on screen (a camera that stuck, not a slide held on a screen recording); not where something full frame covers it |

Next: black or frozen frames and the export's own loudness, measured on
the render; the thumbnail's title read back small (text recognition, the
Vision helper); the creator's own rules, from the notes and brand.

They need the faces lane, a moment rendered through export
([runtime.md](runtime.md)), and targets (architecture.md, layer 7).
