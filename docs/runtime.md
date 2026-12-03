# The runtime: the preview and the export

The runtime turns a recipe ([program.md](program.md)) into pictures and
sound. Two engines read the same recipe:

- **The preview** plays it live in the window, as jove changes it: an
  interpreter with hot reload.
- **The export** renders it at full quality into a file: the compiler
  making the release build.

```
                 ┌─▶ preview (in the window)    working copies (720p) ─▶ what you watch
recipe ──────────┤
                 └─▶ export (background worker)  original recordings  ─▶ the file you upload
```

Both read the recipe and the material: the recordings (the preview their
working copies, export the originals), and the folder's pictures, music and
fonts. Neither reads the index (program.md).

## Each lane, both ways

| Lane | Preview | Export | Shared |
|---|---|---|---|
| Clips | Two video elements taking turns, so a cut never stalls (`src/ui/player.ts`) | Each stretch of the originals trimmed and joined | Frame-exact: the working copy has a constant frame rate |
| Camera | A CSS transform, every frame | ffmpeg crop and scale expressions | ✓ one function computes both (`src/shared/camera.ts`) |
| Graphics | HTML in a sandboxed frame, shown at its times | The same HTML drawn to transparent pictures in a hidden window, laid over at its times | ✓ the same HTML engine |
| Captions | Drawn on a canvas | The same drawing code in a hidden window, saved as picture strips, laid over the bottom (`src/main/render.ts`) | ✓ the same drawing code |
| On top | More video elements, placed | Overlaid, each on only for its window | mostly |
| Looks, effects, transitions | A CSS filter, and a colour wash that rises and falls | An ffmpeg chain, on only for its window (`exportChain`, `src/shared/library.ts`) | ✗ written twice, matched by hand |
| Sound | Voice, music and sounds in step; fades drawn | Voice cleaned, music looped and ducked under speech, sounds mixed, fades, loudness evened | ✗ the preview doesn't duck |
| Designs | HTML at its size (`src/ui/DesignView.tsx`) | The same HTML drawn to PNG or JPEG, at 1× or 2× | ✓ |

The preview runs in the window. Export runs in the background worker
(`src/worker/exporter.ts`) with ffmpeg; graphics and captions are drawn in
hidden windows by the code the preview uses.

## Three promises

1. **What you watch is what you get.** Where the engines share code they
   match; where a thing is described twice (effects) or approximated
   (ducking), the preview can lie, and then neither you nor a check can
   trust it.
2. **Any moment can be checked exactly.** Checks ([checks.md](checks.md))
   and jove's own look need a moment rendered as export will render it
   (`renderMoment`, below).
3. **The same recipe gives the same file.** Fonts ship with the app and
   ffmpeg is a fixed version, so it holds on any Mac.

## What to build

- **One render plan.** The recipe compiled once, in shared code, into a
  flat, worked-out timeline: at each moment, which recording and where in
  it, which part of the frame, which looks at what strength, which
  graphics, which caption, what plays at what volume. The preview walks it;
  export turns it into an ffmpeg graph. The camera already works this way.
- **Effects as data.** Looks expressed in a small set of operations both
  engines implement (brightness, contrast, saturation, hue, blur, vignette,
  a colour wash), with the CSS and the ffmpeg chain generated from them
  rather than written twice. A plugin effect that needs something else
  brings both forms and must pass the comparison.
- **Rendering a moment, and a stretch.** `renderFrame(board, t, size)` and
  `renderStretch(board, from, to, size)` through the export path, at low
  resolution, cached. Checks, jove's look, before-and-after and thumbnails
  use them.
- **The comparison.** The same frames rendered by the preview (captured in
  a hidden window) and by export, compared pixel by pixel within a
  tolerance. Built-ins run it in the test suite; a plugin's look or graphic
  must pass it before jove may use it.
- **Later: incremental export.** Stretches between cuts cached by what's in
  them, so a small change renders only what it touched.

## Order

1. ✓ Rendering a moment through the export path, with captions and
   graphics (`renderMoment`: the board cut down to the moment, rendered by
   `renderVideo`, export's own pipeline); `look_at_board` uses it.
2. ✓ The comparison, for what exists today: in the self-check, a test
   frame through each built-in look as the stage draws it (on a canvas, so
   the numbers are the filter's, not a display's: `filteredPixels`) and
   through its export chain. Looks made from their CSS must agree; the rest
   are measured (Blur 6.3: CSS blur and ffmpeg's gblur differ a little; Mirror agrees since the stage flips the picture as export's hflip does).
   The same comparison (`src/main/compare.ts`) gates a plugin's look:
   plugins.md.
3. The render plan, taking over from the hand-kept pairs: effects first.
4. ✓ Effects as data, for colour: a look's CSS filter is turned into the
   ffmpeg chain that does the same to each pixel (`src/shared/css-filter.ts`:
   the Filter Effects spec's matrices through `colorchannelmixer`, offsets
   through `lutrgb`), and the stage draws it through an sRGB SVG filter
   built from the same numbers (`previewFilter`). A look with only CSS gets
   its export made; the built-in colour looks agree within 0.4 of 255.
   Blur, overlays and flips still have chains of their own.
5. Incremental export.
