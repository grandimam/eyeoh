// hueOf: a project's own colour, from its name, the same everywhere it
// shows (its square in the sidebar and header, its card's placeholder).
export function hueOf(name: string): number {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
}

// ProjectSquare: a project's square: its first letter on its colour.
export function squareStyle(name: string): { background: string } {
  const h = hueOf(name)
  return { background: `linear-gradient(135deg, hsl(${h} 70% 62%), hsl(${(h + 36) % 360} 62% 46%))` }
}
