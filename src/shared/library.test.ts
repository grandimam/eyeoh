import { describe, expect, it } from "vitest"
import { BUILT_IN_EFFECTS, checkFfmpeg, effectFile, exportChain, parseEffectFile, placeEffect, strengthAt } from "./library"

const get = (slug: string) => BUILT_IN_EFFECTS.find((e) => e.slug === slug)!

describe("the library", () => {
  it("reads an effect from its file, and writes it back the same", () => {
    const text = "---\nname: Sunset\nkind: look\ndescription: Warm evening light\ncss: sepia(0.3) saturate(1.3) hue-rotate(-12deg)\noverlay: linear-gradient(rgba(255,120,0,.12), transparent)\nffmpeg: colortemperature=temperature=4500,eq=saturation=1.3\n---\nFor golden-hour talking heads.\n"
    const d = parseEffectFile("sunset", text, "library")
    expect(d).toMatchObject({ slug: "sunset", name: "Sunset", kind: "look", css: "sepia(0.3) saturate(1.3) hue-rotate(-12deg)", shape: "steady", notes: "For golden-hour talking heads.", origin: "library" })
    expect(parseEffectFile("sunset", effectFile(d), "library")).toEqual(d)
  })

  it("refuses what would read files, run commands, or isn't a filter it knows", () => {
    expect(() => checkFfmpeg("movie=/etc/passwd")).toThrow(/files/)
    expect(() => checkFfmpeg("eq=contrast=2[out];[out]null")).toThrow(/labels/)
    expect(() => checkFfmpeg("curves=psfile=/tmp/x.acv")).toThrow(/files/)
    expect(() => checkFfmpeg("zoompan=z=2")).toThrow(/isn't a filter/)
    expect(() => parseEffectFile("x", "---\nname: X\ncss: url(x)\nffmpeg: eq\n---\n", "library")).toThrow(/CSS filter/)
    expect(() => parseEffectFile("x", "---\nname: X\ncss: blur(2px)\noverlay: url(https://x)\nffmpeg: gblur\n---\n", "library")).toThrow(/colours and gradients/)
  })

  it("puts a look on the whole video (replacing the last), an effect at the playhead, a transition on the nearest cut", () => {
    const clips = [{ inMs: 0, outMs: 2000 }, { inMs: 3000, outMs: 5000 }, { inMs: 6000, outMs: 7000 }] // cuts at 2000 and 4000; 5000 long
    let { effects } = placeEffect([], clips, get("warm"), 1234)
    effects = placeEffect(effects, clips, get("noir"), 0).effects
    expect(effects.map((e) => [e.slug, e.fromMs, e.toMs])).toEqual([["noir", 0, null]])
    effects = placeEffect(effects, clips, get("blur"), 1000).effects
    expect(effects.at(-1)).toMatchObject({ slug: "blur", fromMs: 1000, toMs: 3000 })
    effects = placeEffect(effects, clips, get("dip-black"), 3700).effects
    expect(effects.at(-1)).toMatchObject({ slug: "dip-black", fromMs: 3650, toMs: 4350 })
    expect(new Set(effects.map((e) => e.id)).size).toBe(effects.length)
    expect(() => placeEffect([], [{ inMs: 0, outMs: 3000 }], get("flash"), 0)).toThrow(/on a cut/)
  })

  it("exports with its times in, each filter on only while it lasts", () => {
    expect(exportChain({ ...get("teal-orange"), fromMs: 0, toMs: null }, 5000)).toBe(get("teal-orange").ffmpeg)
    expect(exportChain({ ...get("blur"), fromMs: 1000, toMs: 3000 }, 5000)).toBe("gblur=sigma=12:enable='between(t,1.000,3.000)'")
    const dip = exportChain({ ...get("dip-black"), fromMs: 3650, toMs: 4350 }, 5000)
    expect(dip).toContain("abs(t-4.000)/0.350")
    expect(dip).toContain(":enable='between(t,3.650,4.350)'")
    expect(exportChain({ ...get("mirror"), fromMs: 0, toMs: 500 }, 5000)).toBe("hflip=enable='between(t,0.000,0.500)'")
    // A look made from its CSS: each filter of the chain on only while it lasts, quotes kept whole.
    expect(exportChain({ ...get("invert"), fromMs: 0, toMs: 500 }, 5000)).toBe("lutrgb=r='clip(val*-1+255,0,255)':g='clip(val*-1+255,0,255)':b='clip(val*-1+255,0,255)':enable='between(t,0.000,0.500)'")
  })

  it("previews steady while it lasts, a pulse peaking in its middle", () => {
    expect(strengthAt({ fromMs: 1000, toMs: 2000, shape: "steady" }, 1500, 5000)).toBe(1)
    expect(strengthAt({ fromMs: 1000, toMs: 2000, shape: "pulse" }, 1500, 5000)).toBe(1)
    expect(strengthAt({ fromMs: 1000, toMs: 2000, shape: "pulse" }, 1250, 5000)).toBe(0.5)
    expect(strengthAt({ fromMs: 0, toMs: null, shape: "steady" }, 4999, 5000)).toBe(1)
    expect(strengthAt({ fromMs: 1000, toMs: 2000, shape: "steady" }, 2500, 5000)).toBe(0)
  })
})
