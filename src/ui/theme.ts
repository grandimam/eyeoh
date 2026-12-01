// The theme: Paper (light) or Io (dark), remembered between runs. It's set on
// <html data-theme> before the first paint, so there's no flash of the other.
export type Theme = "paper" | "io"

const KEY = "eyeoh.theme"

export function savedTheme(): Theme {
  return localStorage.getItem(KEY) === "io" ? "io" : "paper"
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  localStorage.setItem(KEY, theme)
}
