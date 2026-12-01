// `npm run dev`: serve the UI with Vite (hot reload), then open Electron on
// it. Changes under src/ui reload at once; changes to the main process,
// preload or worker need a restart.
import { spawn } from "node:child_process"
import electron from "electron"
import { createServer } from "vite"

const server = await createServer({ configFile: "vite.config.mts" })
await server.listen()
const url = server.resolvedUrls?.local[0]
if (!url) {
  console.error("vite didn't say where it's serving")
  process.exit(1)
}
server.printUrls()

// Anything after `npm run dev --` goes to the app: `npm run dev -- demo.mov`.
const app = spawn(electron, [".", ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, EYEOH_DEV_URL: url } })
app.on("exit", async (code) => {
  await server.close()
  process.exit(code ?? 0)
})
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => app.kill(signal))
