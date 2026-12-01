import { describe, expect, it } from "vitest"
import { integratedLoudness, progressMs, sceneCuts, shotsFromCuts, silences, whisperProgress, whisperWords } from "./parse"

describe("progressMs", () => {
  it("reads out_time_us and out_time_ms, both microseconds", () => {
    expect(progressMs("out_time_us=1500000")).toBe(1500)
    expect(progressMs("out_time_ms=2500000\n")).toBe(2500)
  })
  it("reads out_time as a clock", () => {
    expect(progressMs("out_time=00:01:02.500000")).toBe(62500)
  })
  it("ignores everything else", () => {
    expect(progressMs("frame=42")).toBeNull()
    expect(progressMs("progress=continue")).toBeNull()
    expect(progressMs("out_time=N/A")).toBeNull()
  })
})

it("sceneCuts reads showinfo's pts_time", () => {
  const log = [
    "[Parsed_showinfo_1 @ 0x6000] config in time_base: 1/15360",
    "[Parsed_showinfo_1 @ 0x6000] n:   0 pts:  37888 pts_time:2.46667 duration:    512",
    "[Parsed_select_0 @ 0x6000] something else pts_time:9",
    "[Parsed_showinfo_1 @ 0x6000] n:   1 pts: 122880 pts_time:8       duration:    512",
  ].join("\n")
  expect(sceneCuts(log)).toEqual([2467, 8000])
})

describe("shotsFromCuts", () => {
  it("covers the recording, cut to cut", () => {
    expect(shotsFromCuts([2467, 8000], 10000)).toEqual([
      { startMs: 0, endMs: 2467 },
      { startMs: 2467, endMs: 8000 },
      { startMs: 8000, endMs: 10000 },
    ])
  })
  it("drops cuts too close together or to an end", () => {
    expect(shotsFromCuts([300, 2000, 2400, 9700], 10000)).toEqual([
      { startMs: 0, endMs: 2000 },
      { startMs: 2000, endMs: 10000 },
    ])
  })
  it("is one shot without cuts", () => {
    expect(shotsFromCuts([], 5000)).toEqual([{ startMs: 0, endMs: 5000 }])
  })
})

it("silences pairs starts and ends, and closes one open at the end", () => {
  const log = [
    "[silencedetect @ 0x1] silence_start: 1.25",
    "[silencedetect @ 0x1] silence_end: 2.5 | silence_duration: 1.25",
    "[silencedetect @ 0x1] silence_start: -0.01",
    "[silencedetect @ 0x1] silence_end: 0.4 | silence_duration: 0.41",
    "[silencedetect @ 0x1] silence_start: 4.2",
  ].join("\n")
  expect(silences(log, 5000)).toEqual([
    { startMs: 1250, endMs: 2500 },
    { startMs: 0, endMs: 400 },
    { startMs: 4200, endMs: 5000 },
  ])
})

it("integratedLoudness reads the summary's I line", () => {
  const log = "[Parsed_ebur128_1 @ 0x1] t: 1.0 M: -20 S: -21 I: -22.0 LUFS\n[Parsed_ebur128_1 @ 0x1] Summary:\n\n  Integrated loudness:\n    I:         -19.2 LUFS\n    Threshold: -29.5 LUFS\n"
  expect(integratedLoudness(log)).toBe(-19.2)
  expect(integratedLoudness("no summary here")).toBeNull()
})

it("whisperProgress", () => {
  expect(whisperProgress("whisper_print_progress_callback: progress =  45%")).toBe(0.45)
  expect(whisperProgress("whisper_init_from_file")).toBeNull()
})

it("whisperWords keeps words, drops empty entries and non-speech", () => {
  const json = {
    transcription: [
      { offsets: { from: 0, to: 10 }, text: "" },
      { offsets: { from: 10, to: 350 }, text: " This" },
      { offsets: { from: 350, to: 490 }, text: " is" },
      { offsets: { from: 490, to: 1100 }, text: " jove." },
      { offsets: { from: 1100, to: 2000 }, text: " [BLANK_AUDIO]" },
      { offsets: { from: 2000, to: 2100 }, text: " (music)" },
    ],
  }
  expect(whisperWords(json)).toEqual([
    { text: "This", startMs: 10, endMs: 350 },
    { text: "is", startMs: 350, endMs: 490 },
    { text: "jove.", startMs: 490, endMs: 1100 },
  ])
  expect(whisperWords({})).toEqual([])
})
