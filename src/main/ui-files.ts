// eyeoh://app serves the built UI (dist/ui) to the window. A custom protocol
// rather than file://, so the page has its own origin and can't read other
// files on the disk.
import path from "node:path"

export const APP_SCHEME = "eyeoh"
export const APP_ORIGIN = `${APP_SCHEME}://app`

// The UI's content security policy: its own scripts only, and footage only
// over eyeoh-media:.
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: eyeoh-media:",
  "media-src eyeoh-media:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
].join("; ")

// originOf is scheme://host. Node's URL says "null" for the origin of a
// custom scheme, so eyeoh compares these instead.
export function originOf(url: string): string | null {
  try {
    const u = new URL(url)
    return `${u.protocol}//${u.host}`
  } catch {
    return null
  }
}

// uiFile maps an eyeoh://app URL to a file under root, or null if it isn't
// one or would leave root.
export function uiFile(url: string, root: string): string | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== `${APP_SCHEME}:` || u.host !== "app") return null
  let p: string
  try {
    p = decodeURIComponent(u.pathname)
  } catch {
    return null
  }
  if (p === "" || p === "/") p = "/index.html"
  const base = path.resolve(root)
  const file = path.resolve(base, "." + p)
  if (!file.startsWith(base + path.sep)) return null
  return file
}
