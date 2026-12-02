import { describe, expect, it } from "vitest"
import { brandSection, cleanProps, componentKind, componentMarkup, DEFAULT_BRAND, findComponents, newComponentId, parseBrand, updateComponent } from "./components"

const frame = { width: 1280, height: 720 }

describe("components", () => {
  it("render inside an element that keeps their kind and fields, and are found again", () => {
    const k = componentKind("thumbnail")!
    const props = cleanProps(k, { headline: "Ship <faster>", side: "right", darken: 300 }, DEFAULT_BRAND)
    expect(props.darken).toBe(90) // kept to the field's range
    const html = `<main>${componentMarkup(k, "c1", props, DEFAULT_BRAND, frame)}</main>`
    expect(html).toContain("Ship &lt;faster&gt;")
    expect(html).toContain("'Archivo Black'")
    const [found] = findComponents(html)
    expect(found).toMatchObject({ id: "c1", kind: "thumbnail", props: { headline: "Ship <faster>", side: "right" } })
    expect(newComponentId(html)).toBe("c2")
  })

  it("re-render with new fields where they are, moves and all", () => {
    const k = componentKind("lower-third")!
    const a = componentMarkup(k, "c1", cleanProps(k, { name: "Ada" }, DEFAULT_BRAND), DEFAULT_BRAND, frame)
    const b = componentMarkup(componentKind("callout")!, "c2", cleanProps(componentKind("callout")!, {}, DEFAULT_BRAND), DEFAULT_BRAND, frame, { x: 10, y: 20, width: 100, height: 80 })
    const moved = (a + b).replace('style="display:block;position:absolute;left:10px', 'style="translate: 5px 6px; display:block;position:absolute;left:10px')
    const next = updateComponent(moved, "c2", { label: "Click here", shape: "box" }, DEFAULT_BRAND, frame)
    const c2 = findComponents(next).find((c) => c.id === "c2")!
    expect(c2.props).toMatchObject({ label: "Click here", shape: "box" })
    expect(c2.style).toContain("translate: 5px 6px")
    expect(next).toContain("Click here")
    expect(next).toContain("Ada") // the other, untouched
    expect(() => updateComponent(next, "c9", {}, DEFAULT_BRAND, frame)).toThrow(/no component "c9"/)
  })

  it("crop and adjust an image by its fields, not by code", () => {
    const k = componentKind("image")!
    const html = componentMarkup(k, "c1", cleanProps(k, { src: "eyeoh-media://file/x.jpg", crop_left: 20, brightness: 80, flip: "horizontal" }, DEFAULT_BRAND), DEFAULT_BRAND, frame)
    expect(html).toContain("object-view-box:inset(0% 0% 0% 20%)")
    expect(html).toContain("brightness(80%)")
    expect(html).toContain("scale:-1 1")
    // Nothing but eyeoh's own pictures.
    expect(cleanProps(k, { src: "https://evil.example/x.jpg" }, DEFAULT_BRAND).src).toBe("")
  })
})

describe("the brand", () => {
  it("is read from EYEOH.md's Brand section, with defaults for what's left out", () => {
    const notes = "# EYEOH.md\n\n## Brand\n- Heading font: Fraunces\n- Colours: #0b0b0b, #fafafa, #ff5a1f (background, text, accent)\n- Logo: brand/logo.png\n\n## Notes\n- Colours: #123456\n"
    const b = parseBrand(notes, (f) => `eyeoh-media://file/${f}`)
    expect(b).toEqual({ heading: "Fraunces", body: "Inter", colors: { background: "#0b0b0b", text: "#fafafa", accent: "#ff5a1f" }, logo: "eyeoh-media://file/brand/logo.png" })
    expect(parseBrand("no brand here")).toEqual(DEFAULT_BRAND)
  })

  it("is written back as a section", () => {
    const s = brandSection({ heading: "Space Grotesk", colors: { accent: "#00ff88" } }, DEFAULT_BRAND)
    expect(s).toBe("## Brand\n- Heading font: Space Grotesk\n- Body font: Inter\n- Colours: #111111, #ffffff, #00ff88 (background, text, accent)")
    expect(parseBrand(`${s}\n`).colors.accent).toBe("#00ff88")
  })
})

describe("a project's own components", () => {
  it("fill their template with fields and the brand, safely, and are known once registered", async () => {
    const { customComponentFrom, registerComponents, componentKind: kindOf, cleanProps: clean, componentMarkup: markup } = await import("./components")
    const c = customComponentFrom({ kind: "Quote Card", label: "Quote card", about: "a quote", template: '<div style="font-family:{{brand.heading}};color:{{tint}}">“{{quote}}”</div>', fields: [{ key: "quote", label: "Quote", type: "text", default: "Hi" }, { key: "tint", label: "Tint", type: "color", default: "#ff0000" }] })
    expect(c.kind).toBe("quote-card")
    expect(() => customComponentFrom({ kind: "x", label: "x", about: "x", template: "<img onerror=alert(1)>", fields: [] })).toThrow(/scripts/)
    expect(() => customComponentFrom({ kind: "thumbnail", label: "x", about: "x", template: "x", fields: [] })).toThrow(/built-in/)
    registerComponents([c])
    const k = kindOf("quote-card")!
    const html = markup(k, "c1", clean(k, { quote: "<b>ship</b>", tint: "red;}" }, DEFAULT_BRAND), DEFAULT_BRAND, frame)
    expect(html).toContain("&lt;b&gt;ship&lt;/b&gt;")
    expect(html).toContain("font-family:'Archivo Black'")
    expect(html).toContain("color:#000000") // a colour that isn't one
    registerComponents([])
    expect(kindOf("quote-card")).toBeUndefined()
  })
})

describe("a component's parts", () => {
  it("keep where the creator moved them when its fields change", async () => {
    const { componentKind: kindOf, cleanProps: clean, componentMarkup: markup, updateComponent: update, keepPartMoves } = await import("./components")
    const k = kindOf("thumbnail")!
    const html = markup(k, "c1", clean(k, { headline: "Ship it", kicker: "new" }, DEFAULT_BRAND), DEFAULT_BRAND, frame)
    expect(html).toContain('data-part="headline"')
    // Moved by hand: the surface adds translate to the part's style.
    const moved = html.replace('data-part="headline" style="', 'data-part="headline" style="translate: 40px -12px; ')
    const next = update(moved, "c1", { headline: "Ship faster" }, DEFAULT_BRAND, frame)
    expect(next).toContain("Ship faster")
    expect(next).toMatch(/data-part="headline" style="translate: 40px -12px; /)
    expect(next).not.toMatch(/data-part="kicker" style="translate/) // only what moved
    expect(keepPartMoves("<div>none</div>", "<p>x</p>")).toBe("<p>x</p>")
  })
})
