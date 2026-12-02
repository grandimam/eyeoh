// The export's renderer: a hidden window the main process opens to draw what
// goes over the video (captions now; titles and end cards later) with the
// same code the stage uses. It only draws: it has no window.eyeoh and makes
// no requests.
import "@fontsource-variable/instrument-sans"
import type { CaptionLine } from "../shared/captions"
import { captionFontReady, drawCaption } from "./caption-draw"

export interface CaptionJob {
  width: number // of the output
  height: number
  strip: number // the height of the strip at the bottom to draw
  lift?: number // where the captions sit (captions.lift)
  lines: CaptionLine[]
  states: Array<{ line: number; lit: number } | null> // null: nothing showing
}

declare global {
  interface Window {
    // renderCaptions draws each state as a transparent PNG strip, as data URLs.
    renderCaptions(job: CaptionJob): Promise<string[]>
  }
}

window.renderCaptions = async (job) => {
  await captionFontReady(job.height)
  const canvas = document.createElement("canvas")
  canvas.width = job.width
  canvas.height = job.strip
  const ctx = canvas.getContext("2d")!
  return job.states.map((s) => {
    ctx.clearRect(0, 0, job.width, job.strip)
    if (s) {
      ctx.save()
      ctx.translate(0, job.strip - job.height)
      drawCaption(ctx, job.lines[s.line]!, s.lit, job.width, job.height, job.lift)
      ctx.restore()
    }
    return canvas.toDataURL("image/png")
  })
}
