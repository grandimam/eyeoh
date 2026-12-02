// The theme: Paper (light) or Io (dark), remembered between runs. It's set on
// <html data-theme> before the first paint, so there's no flash of the other.
export type Theme = "paper" | "io"

const KEY = "eyeoh.theme"

export function savedTheme(): Theme {
  return localStorage.getItem(KEY) === "io" ? "io" : "paper"
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  // jove's dark: .dark on <html>.
  document.documentElement.classList.toggle("dark", theme === "io")
  localStorage.setItem(KEY, theme)
}
