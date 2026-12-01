// The UI, in src/ui. `npm run dev` serves it to the Electron window;
// `npm run build:ui` builds it into dist/ui, which the app serves over
// eyeoh://app.
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  root: "src/ui",
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "../../dist/ui",
    emptyOutDir: true,
  },
})
