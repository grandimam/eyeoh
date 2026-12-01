// eyeoh's main process: the window, the eyeoh: and eyeoh-media: protocols,
// file dialogs, and the worker that does heavy work. The UI reaches all of it
// only through window.eyeoh (preload.ts), and every call is checked here.
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell, type IpcMainInvokeEvent, type OpenDialogOptions } from "electron"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { BIN_DIR_ENV } from "../shared/bins"
import { IPC, type OpenedVideo } from "../shared/ipc"
import { MEDIA_SCHEME, mediaURL, serveMedia } from "./media"
import { runSmoke } from "./smoke"
import { APP_ORIGIN, APP_SCHEME, CSP, originOf, uiFile } from "./ui-files"
import { WorkerClient } from "./worker-client"

protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  { scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
])

// While developing, `npm run dev` serves the UI from Vite and says where.
const devURL = process.env.EYEOH_DEV_URL
const uiOrigin = (devURL && originOf(devURL)) || APP_ORIGIN
const smoke = !!process.env.EYEOH_SMOKE
const UI_ROOT = path.join(__dirname, "..", "..", "ui") // dist/app/main -> dist/ui
const VIDEO_EXTENSIONS = ["mov", "mp4", "m4v", "webm", "mkv"]

// Files the person opened this session: the only ones eyeoh-media: serves and
// the worker reads.
const granted = new Set<string>()

let win: BrowserWindow | undefined
let worker: WorkerClient | undefined

// Videos opened some other way than the dialog wait here until the UI asks
// for them (takeOpened); after that they go straight to it.
const pendingOpens: OpenedVideo[] = []
let uiListening = false

// openFile grants a file and puts it on the canvas.
function openFile(file: string): OpenedVideo {
  const video = grant(file)
  if (uiListening && win && !win.isDestroyed()) win.webContents.send(IPC.videoOpened, video)
  else pendingOpens.push(video)
  return video
}

// videoFilesIn picks the existing video files out of command-line arguments.
function videoFilesIn(args: readonly string[]): string[] {
  return args.filter((a) => VIDEO_EXTENSIONS.includes(path.extname(a).slice(1).toLowerCase()) && fs.existsSync(a))
}

// binDir is where the bundled tools are: inside the app once packaged, else
// resources/bin/<arch> in the repository.
function binDir(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, "bin")
  return path.resolve(__dirname, "..", "..", "..", "resources", "bin", process.arch)
}

function grant(file: string): OpenedVideo {
  const p = path.resolve(file)
  granted.add(p)
  return { path: p, name: path.basename(p), url: mediaURL(p) }
}

// checkSender refuses calls from anything but eyeoh's own UI, such as a page
// the window was somehow sent to.
function checkSender(e: IpcMainInvokeEvent) {
  const url = e.senderFrame?.url
  if (!url || originOf(url) !== uiOrigin) throw new Error("eyeoh: this page can't use the app")
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void app.whenReady().then(start)
}

function start() {
  protocol.handle(APP_SCHEME, async (req) => {
    const file = uiFile(req.url, UI_ROOT)
    if (!file) return new Response("not found", { status: 404 })
    const res = await net.fetch(pathToFileURL(file).toString())
    if (!file.endsWith(".html")) return res
    const headers = new Headers(res.headers)
    headers.set("content-security-policy", CSP)
    return new Response(res.body, { status: res.status, headers })
  })
  protocol.handle(MEDIA_SCHEME, (req) => serveMedia(req.url, req.headers.get("range"), granted))

  worker = new WorkerClient(path.join(__dirname, "..", "worker", "worker.js"), { [BIN_DIR_ENV]: binDir() })

  ipcMain.handle(IPC.openVideo, async (e): Promise<OpenedVideo | null> => {
    checkSender(e)
    const options: OpenDialogOptions = {
      title: "Open a video",
      properties: ["openFile"],
      filters: [{ name: "Video", extensions: VIDEO_EXTENSIONS }],
    }
    const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const file = r.filePaths[0]
    if (r.canceled || !file) return null
    return grant(file)
  })

  ipcMain.handle(IPC.probe, async (e, file: unknown) => {
    checkSender(e)
    if (typeof file !== "string") throw new Error("probe needs a file path")
    const p = path.resolve(file)
    if (!granted.has(p)) throw new Error("eyeoh can only read files you opened")
    return worker!.call("probe", { file: p })
  })

  ipcMain.handle(IPC.takeOpened, (e): OpenedVideo[] => {
    checkSender(e)
    uiListening = true
    return pendingOpens.splice(0)
  })

  if (smoke && process.platform === "darwin") app.dock?.hide()
  createWindow()
  if (smoke) void runSmoke({ win: win!, open: openFile, binDir: binDir() })
  else for (const file of videoFilesIn(process.argv)) openFile(file)

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}

function createWindow() {
  win = new BrowserWindow({
    // On macOS, no title bar: the traffic lights sit in the chat panel's
    // corner, and the UI leaves room for them.
    ...(process.platform === "darwin" ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 18, y: 18 } } : {}),
    width: 1280,
    height: 820,
    minWidth: 800,
    minHeight: 520,
    title: "eyeoh",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "..", "preload", "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: !smoke,
      additionalArguments: [`--eyeoh-origin=${uiOrigin}`, `--eyeoh-version=${app.getVersion()}`],
    },
  })
  const w = win
  if (!smoke) w.once("ready-to-show", () => w.show())
  // A page that's loading again (a reload while developing) has to ask
  // for videos again before it gets any.
  w.webContents.on("did-start-loading", () => {
    uiListening = false
  })
  // The window only ever shows eyeoh's UI. Web links open in the browser.
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: "deny" }
  })
  w.webContents.on("will-navigate", (e, url) => {
    if (originOf(url) === uiOrigin) return
    e.preventDefault()
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
  })
  void w.loadURL(devURL ?? `${APP_ORIGIN}/index.html`)
}

// `eyeoh demo.mov` while eyeoh is open: the running copy opens the file.
app.on("second-instance", (_e, argv) => {
  for (const file of videoFilesIn(argv)) openFile(file)
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
})

// macOS: a video dropped on the Dock icon or opened with "Open With".
app.on("open-file", (e, file) => {
  e.preventDefault()
  if (videoFilesIn([file]).length > 0) openFile(file)
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})

app.on("will-quit", () => worker?.stop())
