// Layers and designs are HTML and CSS, often written by the AI, and what the
// AI writes can be steered by a recording's own words. So they're drawn only
// as documents that can't do anything: the stage shows them in an iframe
// sandboxed with no permissions (no scripts, no same origin), export draws
// them in a hidden window with JavaScript off, and the document's own policy
// allows nothing but inline styles and images from eyeoh (frames of the
// recording) or data: URLs. Tags that could navigate or load something are
// removed first.
// See docs/design.md, "Hard parts".

const POLICY = "default-src 'none'; img-src eyeoh-media: data:; style-src 'unsafe-inline'; font-src data:"
const DROP = /<\s*\/?\s*(script|iframe|frame|frameset|object|embed|meta|base|link|form|portal|noscript)\b[^>]*>/gi

// cleanHtml removes tags that could run, navigate or load something.
export function cleanHtml(html: string): string {
  let out = html
  // Again until nothing changes: removing one tag can join the pieces of
  // another ("<scr<script>ipt>").
  for (let i = 0; i < 5; i++) {
    const next = out.replace(DROP, "")
    if (next === out) break
    out = next
  }
  return out.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "").replace(/(href|src|action|formaction)\s*=\s*(["']?)\s*javascript:[^"'>\s]*\2/gi, "")
}

// layerDocument is a whole HTML document for a layer or design, laid out at
// width × height. transparent leaves the background clear, for a layer drawn
// over video.
export function layerDocument(html: string, css: string, width: number, height: number, transparent: boolean): string {
  const base = `html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;${transparent ? "background:transparent;" : "background:#fff;"}}*,*::before,*::after{box-sizing:border-box}`
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><style>${base}</style><style>${css.replace(/<\/style/gi, "<\\/style")}</style></head><body>${cleanHtml(html)}</body></html>`
}
