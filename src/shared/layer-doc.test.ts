import { describe, expect, it } from "vitest"
import { cleanHtml, layerDocument } from "./layer-doc"

describe("layer documents", () => {
  it("removes what could run, navigate or load", () => {
    const dirty = `<h1 onclick="steal()">Hi</h1><script>steal()</script><meta http-equiv="refresh" content="0;url=https://x.example/?d=secret"><iframe src="https://x.example"></iframe><a href="javascript:steal()">a</a><link rel="stylesheet" href="https://x.example/a.css"><base href="https://x.example/"><img src="eyeoh-media://file/a.jpg" onerror="x()">`
    const clean = cleanHtml(dirty)
    for (const bad of ["<script", "<meta", "<iframe", "<link", "<base", "onclick", "onerror", "javascript:"]) expect(clean.toLowerCase()).not.toContain(bad)
    expect(clean).toContain("<h1>Hi</h1>")
    expect(clean).toContain('<img src="eyeoh-media://file/a.jpg">')
  })

  it("survives tags nested to slip through one pass", () => {
    expect(cleanHtml("<scr<script>ipt>x</script>")).not.toMatch(/<script/i)
  })

  it("is a whole document with a policy that allows only styles and eyeoh's images", () => {
    const doc = layerDocument("<p>x</p>", "p{color:red}</style><script>x()</script>", 1280, 720, true)
    expect(doc).toContain(`content="default-src 'none'; img-src eyeoh-media: data:; style-src 'unsafe-inline'; font-src 'self' data:"`)
    expect(doc).toContain("width:1280px;height:720px")
    expect(doc).toContain("background:transparent")
    expect(doc).not.toContain("</style><script>")
    expect(layerDocument("", "", 10, 10, false)).toContain("background:#fff")
  })
})
