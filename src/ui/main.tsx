import "@fontsource-variable/inter"
import "@fontsource-variable/instrument-sans" // captions on the stage
import "@fontsource-variable/jetbrains-mono"
import "@fontsource-variable/space-grotesk"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { App } from "./App"
import "./index.css"
import { applyTheme, savedTheme } from "./theme"

applyTheme(savedTheme())

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
