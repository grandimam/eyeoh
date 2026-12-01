import path from "node:path"
import { describe, expect, it } from "vitest"
import { originOf, uiFile } from "./ui-files"

describe("uiFile", () => {
  const root = path.resolve("/app/dist/ui")

  it("maps the root to index.html and paths to files under it", () => {
    expect(uiFile("eyeoh://app/", root)).toBe(path.join(root, "index.html"))
    expect(uiFile("eyeoh://app/index.html", root)).toBe(path.join(root, "index.html"))
    expect(uiFile("eyeoh://app/assets/index-abc.js", root)).toBe(path.join(root, "assets", "index-abc.js"))
  })

  it("never leaves the UI's folder", () => {
    // Encoded slashes would climb out once decoded: refused.
    expect(uiFile("eyeoh://app/..%2f..%2fsecret.txt", root)).toBeNull()
    expect(uiFile("eyeoh://app/%2e%2e%2f%2e%2e%2fsecret.txt", root)).toBeNull()
    // The URL parser collapses these before eyeoh sees them, so they land
    // inside the folder (and find nothing there).
    expect(uiFile("eyeoh://app/%2e%2e/%2e%2e/secret.txt", root)).toBe(path.join(root, "secret.txt"))
    expect(uiFile("eyeoh://app/%2Fetc%2Fpasswd", root)).toBe(path.join(root, "etc", "passwd"))
  })

  it("serves only eyeoh://app", () => {
    expect(uiFile("eyeoh://other/index.html", root)).toBeNull()
    expect(uiFile("https://app/index.html", root)).toBeNull()
    expect(uiFile("eyeoh://app/%E0%A4%A", root)).toBeNull()
  })
})

it("originOf works for custom schemes, where URL.origin says null", () => {
  expect(originOf("eyeoh://app/index.html")).toBe("eyeoh://app")
  expect(originOf("http://localhost:5173/")).toBe("http://localhost:5173")
  expect(originOf("nonsense")).toBeNull()
})
