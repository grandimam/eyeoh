// The UI, in src/ui. `npm run dev` serves it to the Electron window;
// `npm run build:ui` builds it into dist/ui, which the app serves over
// eyeoh://app. Two pages: index.html, the app; render.html, the hidden page
// export draws captions with.
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

const page = (name: string) => fileURLToPath(new URL(`src/ui/${name}`, import.meta.url))

export default defineConfig({
  root: "src/ui",
  plugins: [react(), tailwindcss()],
  // jove's components import from "@/…" (src/ui).
  resolve: { alias: { "@": fileURLToPath(new URL("src/ui", import.meta.url)) } },
  build: {
    outDir: "../../dist/ui",
    emptyOutDir: true,
    // Fonts and images stay files: the window's content security policy
    // doesn't allow data: URLs for them.
    assetsInlineLimit: 0,
    rollupOptions: {
      input: { app: page("index.html"), render: page("render.html") },
    },
  },
})
