import { describe, expect, it } from "vitest"
import { fitWords } from "./words"

// whisper.cpp's real timings for "So um today I want to show you eye oh.
// [pause] It edits video by reading the transcript. [pause] You just ask.",
// against the pauses ffmpeg measured in the audio.
const whisper = [
  ["So", 160, 210], ["U.M.", 210, 1170], ["Today", 1170, 1750], ["I", 1750, 1930], ["want", 1930, 2450], ["to", 2450, 2730], ["show", 2730, 3290], ["U.I.O.", 3290, 4800],
  ["It", 4800, 5030], ["edits", 5030, 5610], ["video", 5610, 6190], ["by", 6540, 6790], ["reading", 6790, 7930], ["the", 7930, 9120], ["transcript.", 9120, 9120],
  ["You", 9120, 9320], ["just", 9320, 9620], ["ask.", 9620, 10290],
].map(([text, startMs, endMs]) => ({ text: text as string, startMs: startMs as number, endMs: endMs as number }))
const pauses = [{ startMs: 2764, endMs: 4683 }, { startMs: 7351, endMs: 9050 }]

describe("fitWords", () => {
  const fitted = fitWords(whisper, pauses)
  const at = (text: string) => fitted.find((w) => w.text === text)!

  it("leaves no word inside a pause", () => {
    for (const w of fitted) for (const p of pauses) expect(w.endMs <= p.startMs || w.startMs >= p.endMs, `${w.text} ${w.startMs}–${w.endMs}`).toBe(true)
  })

  it("puts a sentence's words before the pause that follows it, in order", () => {
    expect(at("U.I.O.").endMs).toBe(2764)
    expect(at("transcript.").endMs).toBeLessThanOrEqual(7351)
    expect(at("It").startMs).toBe(4800)
    expect(at("You").startMs).toBe(9120)
    for (let i = 1; i < fitted.length; i++) expect(fitted[i]!.startMs).toBeGreaterThanOrEqual(fitted[i - 1]!.startMs)
  })

  it("keeps each word's share of its sentence", () => {
    // "So" starts the recording's speech where whisper said; the sentence is
    // squeezed from 160–4800 into 160–2764.
    expect(at("So").startMs).toBe(160)
    const scale = (2764 - 160) / (4800 - 160)
    expect(at("want").startMs).toBe(Math.round(160 + (1930 - 160) * scale))
  })

  it("changes nothing when whisper's words already miss the pauses", () => {
    const words = [{ text: "a", startMs: 0, endMs: 400 }, { text: "b", startMs: 1500, endMs: 1800 }]
    expect(fitWords(words, [{ startMs: 500, endMs: 1400 }])).toEqual(words)
    expect(fitWords(words, [])).toEqual(words)
  })

  it("moves words that start inside a pause at the very start to its end", () => {
    const words = [{ text: "hi", startMs: 100, endMs: 600 }, { text: "there", startMs: 600, endMs: 900 }]
    expect(fitWords(words, [{ startMs: 0, endMs: 500 }])).toEqual([{ text: "hi", startMs: 500, endMs: 600 }, { text: "there", startMs: 600, endMs: 900 }])
  })
})
