// Draws a caption line, with one word lit, onto a canvas. The stage draws
// captions over the video with this, and export draws every state of every
// line with it in a hidden window (render.ts), so what plays in jove is what
// ends up in the file. Sizes are fractions of the frame's height, so a small
// board and a 4K export look alike.
import { CAPTION_LIFT, captionStrip, type CaptionLine } from "../shared/captions"

export const CAPTION_FONT = '"Instrument Sans Variable", "Helvetica Neue", Arial, sans-serif'
const WEIGHT = 620
const SIZE = 0.056 // of the frame's height
const MAX_WIDTH = 0.86 // of the width
const LINE_HEIGHT = 1.22
const TEXT = "#ffffff"
const LIT = "#f2b33d" // sulfur: the word being said
const OUTLINE = "rgba(0, 0, 0, 0.62)"

// STRIP is how much of the bottom of the frame captions can reach, as a
// fraction of the height, where they usually sit: export draws only that
// strip (captionStrip says how much at another lift).
export const STRIP = captionStrip()

// captionFontReady waits for the caption font, so the first caption isn't
// drawn in a fallback.
export function captionFontReady(height = 100): Promise<unknown> {
  return document.fonts.load(`${WEIGHT} ${Math.round(height * SIZE)}px ${CAPTION_FONT}`)
}

export function drawCaption(ctx: CanvasRenderingContext2D, line: CaptionLine, lit: number, width: number, height: number, lift: number = CAPTION_LIFT) {
  const size = height * SIZE
  ctx.font = `${WEIGHT} ${size}px ${CAPTION_FONT}`
  ctx.textBaseline = "alphabetic"
  const space = ctx.measureText(" ").width + size * 0.06 // a little extra: the outline eats into the gaps
  const words = line.words.map((w, i) => ({ text: w.text, width: ctx.measureText(w.text).width, i }))

  // Wrap into rows no wider than MAX_WIDTH.
  const rows: Array<typeof words> = [[]]
  let rowWidth = 0
  for (const w of words) {
    const row = rows[rows.length - 1]!
    const add = row.length === 0 ? w.width : space + w.width
    if (row.length > 0 && rowWidth + add > width * MAX_WIDTH) {
      rows.push([w])
      rowWidth = w.width
    } else {
      row.push(w)
      rowWidth += add
    }
  }

  ctx.lineJoin = "round"
  ctx.lineWidth = size * 0.16
  ctx.strokeStyle = OUTLINE
  const bottom = height * (1 - lift)
  rows.forEach((row, r) => {
    const y = bottom - (rows.length - 1 - r) * size * LINE_HEIGHT
    const total = row.reduce((n, w, k) => n + w.width + (k > 0 ? space : 0), 0)
    let x = (width - total) / 2
    for (const w of row) {
      ctx.strokeText(w.text, x, y)
      x += w.width + space
    }
    x = (width - total) / 2
    for (const w of row) {
      ctx.fillStyle = w.i === lit ? LIT : TEXT
      ctx.fillText(w.text, x, y)
      x += w.width + space
    }
  })
}
