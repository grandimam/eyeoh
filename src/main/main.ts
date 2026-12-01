// eyeoh's main process: the window, the eyeoh: and eyeoh-media: protocols,
// file dialogs, and the worker that does heavy work. The UI reaches all of it
// only through window.eyeoh (preload.ts), and every call is checked here.
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell, type IpcMainInvokeEvent, type OpenDialogOptions } from "electron"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import fs from "node:fs"
import { BIN_DIR_ENV } from "../shared/bins"
import { Edit } from "../shared/edit"
import { IPC, type EditResult, type ExportedVideo, type ImportedVideo, type OpenedVideo } from "../shared/ipc"
import { VIDEO_EXTENSIONS, videoFilesIn } from "./args"
import { Access, MEDIA_SCHEME, mediaURL, serveMedia } from "./media"
import { ProjectStore } from "./projects"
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

// Files the person opened this session: the only ones the worker reads.
// eyeoh-media: serves those, and what eyeoh made in the project folder.
const granted = new Set<string>()
const access = new Access()
// Files eyeoh exported this session: the only ones showFile shows.
const exported = new Set<string>()

let win: BrowserWindow | undefined
let worker: WorkerClient | undefined
let projects: ProjectStore | undefined

// The session's projects go in ~/Movies/eyeoh (EYEOH_PROJECTS_DIR elsewhere).
function store(): ProjectStore {
  projects ??= new ProjectStore(process.env.EYEOH_PROJECTS_DIR || path.join(app.getPath("videos"), "eyeoh"))
  return projects
}

// The speech model `npm run fetch-model` downloads.
function modelPath(): string {
  return process.env.EYEOH_WHISPER_MODEL || path.join(app.getPath("userData"), "models", "ggml-base.en.bin")
}

function tildify(p: string): string {
  const home = os.homedir()
  return p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p
}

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


// binDir is where the bundled tools are: inside the app once packaged, else
// resources/bin/<arch> in the repository.
function binDir(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, "bin")
  return path.resolve(__dirname, "..", "..", "..", "resources", "bin", process.arch)
}

function grant(file: string): OpenedVideo {
  const p = path.resolve(file)
  granted.add(p)
  access.allowFile(p)
  return { path: p, name: path.basename(p), url: mediaURL(p) }
}

function openedFile(file: unknown): string {
  if (typeof file !== "string") throw new Error("this needs a file path")
  const p = path.resolve(file)
  if (!granted.has(p)) throw new Error("eyeoh can only read files you opened")
  return p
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
  protocol.handle(MEDIA_SCHEME, (req) => serveMedia(req.url, req.headers.get("range"), access))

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
    return worker!.call("probe", { file: openedFile(file) })
  })

  ipcMain.handle(IPC.importVideo, async (e, file: unknown): Promise<ImportedVideo> => {
    checkSender(e)
    const p = openedFile(file)
    const info = await worker!.call("probe", { file: p })
    const projects = store()
    const { sourceId, boardId } = projects.addVideo(p, info)
    const dir = projects.dir!
    access.allowDir(dir)
    const sender = e.sender
    const index = await worker!.call(
      "import",
      { source: p, sourceId, durationMs: info.durationMs, fps: info.fps, hasAudio: info.hasAudio, proxyPath: projects.proxyPath(sourceId), indexDir: projects.indexDir(sourceId), modelPath: modelPath() },
      (progress) => {
        if (!sender.isDestroyed()) sender.send(IPC.importProgress, { path: p, progress })
      },
    )
    return {
      project: { name: projects.project!.name, dir, displayDir: tildify(dir) },
      sourceId,
      board: projects.board(boardId),
      index: { ...index, proxy: mediaURL(index.proxy), shots: index.shots.map((s) => ({ ...s, frame: mediaURL(s.frame) })) },
    }
  })

  ipcMain.handle(IPC.edit, (e, boardId: unknown, edit: unknown, label: unknown): EditResult => {
    checkSender(e)
    if (typeof boardId !== "string") throw new Error("this needs a board")
    const text = typeof label === "string" ? label.slice(0, 200) : "edit"
    return store().edit(boardId, Edit.parse(edit), text)
  })

  ipcMain.handle(IPC.undo, (e): EditResult | null => {
    checkSender(e)
    return projects ? projects.undo() : null
  })

  ipcMain.handle(IPC.redo, (e): EditResult | null => {
    checkSender(e)
    return projects ? projects.redo() : null
  })

  ipcMain.handle(IPC.exportBoard, async (e, boardId: unknown): Promise<ExportedVideo> => {
    checkSender(e)
    if (typeof boardId !== "string" || !projects) throw new Error("there's no such board")
    const board = projects.board(boardId)
    if (board.layers.length > 0 || board.captions.enabled) throw new Error("titles and captions don't export yet")
    const sources = Object.fromEntries(projects.project!.sources.map((s) => [s.id, { file: s.file, hasAudio: s.hasAudio }]))
    const missing = board.clips.map((c) => sources[c.source]!.file).find((f) => !fs.existsSync(f))
    if (missing) throw new Error(`the recording isn't there any more: ${tildify(missing)}`)
    const dest = projects.exportPath(board.name)
    const sender = e.sender
    const r = await worker!.call("export", { sources, clips: board.clips, output: board.output, audio: board.audio, dest }, ({ overall }) => {
      if (!sender.isDestroyed()) sender.send(IPC.exportProgress, { boardId, overall })
    })
    exported.add(r.file)
    return { file: r.file, name: path.basename(r.file), displayPath: tildify(r.file), durationMs: r.durationMs, sizeBytes: r.sizeBytes }
  })

  ipcMain.handle(IPC.showFile, (e, file: unknown) => {
    checkSender(e)
    if (typeof file !== "string" || !exported.has(file)) throw new Error("eyeoh can only show files it exported")
    shell.showItemInFolder(file)
  })

  ipcMain.handle(IPC.takeOpened, (e): OpenedVideo[] => {
    checkSender(e)
    uiListening = true
    return pendingOpens.splice(0)
  })

  if (smoke && process.platform === "darwin") app.dock?.hide()
  createWindow()
  if (smoke) void runSmoke({ win: win!, open: openFile, binDir: binDir(), modelPath: modelPath() })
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
