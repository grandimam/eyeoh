// `npm run icon`: renders assets/brand/app-icon.svg to resources/icon.png,
// 1024 px with a transparent background, using Chromium (Electron), which
// draws SVG arcs exactly. electron-builder makes the .icns from the PNG, and
// the Dock shows it while developing.
const { app, BrowserWindow, nativeImage, screen } = require("electron")
const fs = require("node:fs")
const path = require("node:path")

const root = path.resolve(__dirname, "..")
const SIZE = 1024

app.on("window-all-closed", () => {})
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(root, "assets", "brand", "app-icon.svg"), "utf8")
  const scale = screen.getPrimaryDisplay().scaleFactor || 1
  const win = new BrowserWindow({ show: false, width: Math.ceil(SIZE / scale), height: Math.ceil(SIZE / scale), useContentSize: true, frame: false, transparent: true, hasShadow: false, backgroundColor: "#00000000", enableLargerThanScreen: true, webPreferences: { javascript: false, backgroundThrottling: false } })
  const page = path.join(app.getPath("temp"), "eyeoh-icon.html")
  fs.writeFileSync(page, `<!doctype html><style>html,body{margin:0;width:${SIZE}px;height:${SIZE}px;background:transparent;overflow:hidden}svg{display:block;width:${SIZE}px;height:${SIZE}px}</style>${svg}`)
  await win.loadFile(page)
  win.webContents.setZoomFactor(1 / scale)
  await new Promise((r) => setTimeout(r, 400))
  let img = await win.webContents.capturePage(undefined, { stayHidden: true })
  if (img.getSize().width !== SIZE) img = img.resize({ width: SIZE, height: SIZE, quality: "best" })
  // As plain sRGB: a capture comes in the display's colour space (see
  // toSrgb in src/main/render.ts).
  const decoded = nativeImage.createFromBuffer(img.toPNG())
  img = nativeImage.createFromBitmap(decoded.toBitmap(), decoded.getSize())
  fs.writeFileSync(path.join(root, "resources", "icon.png"), img.toPNG())
  fs.rmSync(page, { force: true })
  console.log(`icon: resources/icon.png, ${img.getSize().width}×${img.getSize().height}`)
  app.exit(0)
})
