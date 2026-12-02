// The preload gives the UI window.eyeoh, its only way to the rest of the app.
// It runs sandboxed, so it can't load other files: the channel names below
// repeat IPC in shared/ipc.ts (a test checks they match), and types are
// imported for checking only.
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from "electron"
import type { Edit } from "../shared/edit"
import type { AssetEntry, LayerOp, ProjectState, RecordingState, AiProgressEvent, AiStatus, AskContext, AskResult, DesignChange, EditResult, Exported, ExportProgressEvent, EyeohBridge, ImportedImage, ImportedVideo, ImportProgressEvent, OpenedVideo, OpenResult, ProbeResult } from "../shared/ipc"
import type { DesignExport, ExportPreset } from "../shared/presets"
import type { Aspect, DesignSize } from "../shared/project"

function arg(name: string): string | undefined {
  const prefix = `--${name}=`
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length)
}

const origin = arg("eyeoh-origin")

// Only jove's own pages get the bridge. The main process checks the sender
// again on every call.
if (origin && `${window.location.protocol}//${window.location.host}` === origin) {
  const bridge: EyeohBridge = {
    version: arg("eyeoh-version") ?? "",
    platform: process.platform,
    open: (page?: string): Promise<OpenResult | null> => ipcRenderer.invoke("eyeoh:file:open", page === undefined ? undefined : String(page)),
    openPath: (file: string, page?: string, at?: { x: number; y: number }): Promise<OpenResult> => ipcRenderer.invoke("eyeoh:file:open-path", String(file), page === undefined ? undefined : String(page), at ? { x: Number(at.x), y: Number(at.y) } : undefined),
    placeBoards: (moves: Array<{ id: string; x: number; y: number }>): Promise<EditResult> => ipcRenderer.invoke("eyeoh:boards:place", moves.map((m) => ({ id: String(m.id), x: Number(m.x), y: Number(m.y) }))),
    probe: (file: string): Promise<ProbeResult> => ipcRenderer.invoke("eyeoh:video:probe", String(file)),
    takeOpened: (): Promise<OpenedVideo[]> => ipcRenderer.invoke("eyeoh:video:take-opened"),
    openFolder: (): Promise<boolean> => ipcRenderer.invoke("eyeoh:project:open-folder"),
    newProject: (): Promise<boolean> => ipcRenderer.invoke("eyeoh:project:new"),
    openRecent: (dir: string): Promise<void> => ipcRenderer.invoke("eyeoh:project:open-recent", String(dir)),
    projectState: (): Promise<ProjectState> => ipcRenderer.invoke("eyeoh:project:state"),
    copyIn: (file: string): Promise<string> => ipcRenderer.invoke("eyeoh:project:copy-in", String(file)),
    listFiles: (): Promise<AssetEntry[]> => ipcRenderer.invoke("eyeoh:project:files"),
    projectBrand: () => ipcRenderer.invoke("eyeoh:project:brand"),
    recipes: () => ipcRenderer.invoke("eyeoh:project:recipes"),
    components: () => ipcRenderer.invoke("eyeoh:project:components"),
    onProjectChanged: (listener: () => void) => {
      const handler = () => listener()
      ipcRenderer.on("eyeoh:project:changed", handler)
      return () => void ipcRenderer.removeListener("eyeoh:project:changed", handler)
    },
    onFilesChanged: (listener: () => void) => {
      const handler = () => listener()
      ipcRenderer.on("eyeoh:project:files-changed", handler)
      return () => void ipcRenderer.removeListener("eyeoh:project:files-changed", handler)
    },
    onRecordingReady: (listener: (r: RecordingState) => void) => {
      const handler = (_e: IpcRendererEvent, r: RecordingState) => listener(r)
      ipcRenderer.on("eyeoh:project:recording-ready", handler)
      return () => void ipcRenderer.removeListener("eyeoh:project:recording-ready", handler)
    },
    onRecordingFailed: (listener: (r: { path: string; error: string }) => void) => {
      const handler = (_e: IpcRendererEvent, r: { path: string; error: string }) => listener(r)
      ipcRenderer.on("eyeoh:project:recording-failed", handler)
      return () => void ipcRenderer.removeListener("eyeoh:project:recording-failed", handler)
    },
    boardFromRecording: (sourceId: string, page?: string, at?: { x: number; y: number }) => ipcRenderer.invoke("eyeoh:assets:board-from-recording", String(sourceId), page === undefined ? undefined : String(page), at ? { x: Number(at.x), y: Number(at.y) } : undefined),
    boardFromAsset: (file: string, page?: string, at?: { x: number; y: number }) => ipcRenderer.invoke("eyeoh:assets:board-from-asset", String(file), page === undefined ? undefined : String(page), at ? { x: Number(at.x), y: Number(at.y) } : undefined),
    importVideo: (file: string): Promise<ImportedVideo> => ipcRenderer.invoke("eyeoh:video:import", String(file)),
    onImportProgress: (listener: (e: ImportProgressEvent) => void) => {
      const handler = (_e: IpcRendererEvent, ev: ImportProgressEvent) => listener(ev)
      ipcRenderer.on("eyeoh:import:progress", handler)
      return () => {
        ipcRenderer.removeListener("eyeoh:import:progress", handler)
      }
    },
    edit: (boardId: string, edit: Edit, label: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:project:edit", String(boardId), edit, String(label)),
    editMany: (boardId: string, edits: Edit[], label: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:project:edit-many", String(boardId), edits, String(label)),
    undo: (): Promise<EditResult | null> => ipcRenderer.invoke("eyeoh:project:undo"),
    redo: (): Promise<EditResult | null> => ipcRenderer.invoke("eyeoh:project:redo"),
    exportBoard: (boardId: string, preset?: ExportPreset | DesignExport): Promise<Exported> => ipcRenderer.invoke("eyeoh:board:export", String(boardId), preset === undefined ? undefined : String(preset)),
    newVersion: (boardId: string, aspect: Aspect): Promise<EditResult> => ipcRenderer.invoke("eyeoh:board:version", String(boardId), String(aspect)),
    newShort: (boardId: string, aspect: Aspect, range?: { fromMs: number; toMs: number }): Promise<EditResult> => ipcRenderer.invoke("eyeoh:board:short", String(boardId), String(aspect), range ? { fromMs: Number(range.fromMs), toMs: Number(range.toMs) } : null),
    updateDesign: (boardId: string, change: DesignChange, label: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:design:update", String(boardId), change, String(label)),
    duplicateBoard: (boardId: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:board:duplicate", String(boardId)),
    importImage: (file: string): Promise<ImportedImage> => ipcRenderer.invoke("eyeoh:image:import", String(file)),
    pathForFile: (file: File): string => webUtils.getPathForFile(file),
    newDesign: (size: DesignSize, page?: string): Promise<EditResult & { project: ImportedVideo["project"] }> => ipcRenderer.invoke("eyeoh:design:new", String(size), page === undefined ? undefined : String(page)),
    newPage: (name?: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:page:new", name === undefined ? undefined : String(name)),
    renamePage: (pageId: string, name: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:page:rename", String(pageId), String(name)),
    removePage: (pageId: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:page:remove", String(pageId)),
    moveBoard: (boardId: string, pageId: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:board:move", String(boardId), String(pageId)),
    removeBoard: (boardId: string): Promise<EditResult> => ipcRenderer.invoke("eyeoh:board:remove", String(boardId)),
    keepOption: (keep: string, drop: string[]): Promise<EditResult> => ipcRenderer.invoke("eyeoh:board:keep-option", String(keep), drop.map(String)),
    editLayer: (boardId: string, op: LayerOp): Promise<EditResult> => ipcRenderer.invoke("eyeoh:board:edit-layer", String(boardId), JSON.parse(JSON.stringify(op))),
    onExportProgress: (listener: (e: ExportProgressEvent) => void) => {
      const handler = (_e: IpcRendererEvent, ev: ExportProgressEvent) => listener(ev)
      ipcRenderer.on("eyeoh:export:progress", handler)
      return () => {
        ipcRenderer.removeListener("eyeoh:export:progress", handler)
      }
    },
    showFile: (file: string): Promise<void> => ipcRenderer.invoke("eyeoh:file:show", String(file)),
    aiStatus: (): Promise<AiStatus> => ipcRenderer.invoke("eyeoh:ai:status"),
    ask: (boardId: string, request: string, context: AskContext): Promise<AskResult> => ipcRenderer.invoke("eyeoh:ai:ask", String(boardId), String(request), context),
    start: (paths: string[], name: string, channel?: string): Promise<void> => ipcRenderer.invoke("eyeoh:project:start", paths.map(String), String(name), channel),
    chooseRecordings: (): Promise<string[]> => ipcRenderer.invoke("eyeoh:project:choose"),
    newVideo: (channel?: string): Promise<void> => ipcRenderer.invoke("eyeoh:project:new-video", channel),
    channels: () => ipcRenderer.invoke("eyeoh:channels"),
    newChannel: (name: string) => ipcRenderer.invoke("eyeoh:channels:new", String(name)),
    renameChannel: (id: string, name: string) => ipcRenderer.invoke("eyeoh:channels:rename", String(id), String(name)),
    moveProject: (dir: string, channel: string) => ipcRenderer.invoke("eyeoh:channels:move", String(dir), String(channel)),
    settings: () => ipcRenderer.invoke("eyeoh:settings:get"),
    setModel: (model: string) => ipcRenderer.invoke("eyeoh:settings:model", String(model)),
    setEngine: (engine: string) => ipcRenderer.invoke("eyeoh:settings:engine", String(engine)),
    setClaudeModel: (model: string) => ipcRenderer.invoke("eyeoh:settings:claude-model", String(model)),
    chooseProjectsDir: () => ipcRenderer.invoke("eyeoh:settings:projects-dir"),
    planProduction: (brief: string, context: { chat: string; page: string | null }) => ipcRenderer.invoke("eyeoh:ai:plan-production", String(brief), { chat: String(context.chat), page: context.page === null ? null : String(context.page) }),
    stopAsking: (boardId: string): Promise<void> => ipcRenderer.invoke("eyeoh:ai:stop", String(boardId)),
    forgetChat: (chat: string): Promise<void> => ipcRenderer.invoke("eyeoh:ai:forget", String(chat)),
    rewindTask: (task: string, step: number) => ipcRenderer.invoke("eyeoh:ai:rewind", String(task), Number(step)),
    peaks: (sourceId: string): Promise<string> => ipcRenderer.invoke("eyeoh:media:peaks", String(sourceId)),
    effects: () => ipcRenderer.invoke("eyeoh:library:effects"),
    applyEffect: (boardId: string, slug: string, atMs: number) => ipcRenderer.invoke("eyeoh:library:apply", String(boardId), String(slug), Number(atMs)),
    removeEffect: (boardId: string, id: string) => ipcRenderer.invoke("eyeoh:library:remove", String(boardId), String(id)),
    showLibrary: (): Promise<void> => ipcRenderer.invoke("eyeoh:library:show"),
    closeProject: (): Promise<void> => ipcRenderer.invoke("eyeoh:project:close"),
    showProject: (dir: string): Promise<void> => ipcRenderer.invoke("eyeoh:project:show", String(dir)),
    forgetRecent: (dir: string) => ipcRenderer.invoke("eyeoh:project:forget-recent", String(dir)),
    deleteProject: (dir: string) => ipcRenderer.invoke("eyeoh:project:delete", String(dir)),
    addPieces: (items: unknown, by?: string) => ipcRenderer.invoke("eyeoh:pieces:add", items, by),
    updatePiece: (id: string, patch: unknown) => ipcRenderer.invoke("eyeoh:pieces:update", String(id), patch),
    removePiece: (id: string) => ipcRenderer.invoke("eyeoh:pieces:remove", String(id)),
    openDroppedFolder: (dir: string): Promise<void> => ipcRenderer.invoke("eyeoh:project:open-dropped", String(dir)),
    showProjectsHome: (): Promise<void> => ipcRenderer.invoke("eyeoh:project:show-home"),
    runBoardTool: (boardId: string, name: string, args: Record<string, unknown>) => ipcRenderer.invoke("eyeoh:tools:run", String(boardId), String(name), args),
    addFiles: (): Promise<string[]> => ipcRenderer.invoke("eyeoh:project:add-files"),
    toolsOverview: () => ipcRenderer.invoke("eyeoh:tools:overview"),
    editServices: (): Promise<void> => ipcRenderer.invoke("eyeoh:tools:edit-services"),
    reconnectServices: () => ipcRenderer.invoke("eyeoh:tools:reconnect"),
    chats: () => ipcRenderer.invoke("eyeoh:project:chats"),
    saveChats: (dir: string, chats: unknown[]): Promise<void> => ipcRenderer.invoke("eyeoh:project:save-chats", String(dir), chats),
    answerAgent: (id: string, answer: string): Promise<void> => ipcRenderer.invoke("eyeoh:ai:answer", String(id), String(answer)),
    setApiKey: (key: string): Promise<AiStatus> => ipcRenderer.invoke("eyeoh:ai:set-key", String(key)),
    projectNotes: (): Promise<{ project: boolean; empty: boolean }> => ipcRenderer.invoke("eyeoh:project:notes"),
    openNotes: (): Promise<void> => ipcRenderer.invoke("eyeoh:project:open-notes"),
    openAssets: (): Promise<void> => ipcRenderer.invoke("eyeoh:project:open-assets"),
    onAiProgress: (listener: (e: AiProgressEvent) => void) => {
      const handler = (_e: IpcRendererEvent, ev: AiProgressEvent) => listener(ev)
      ipcRenderer.on("eyeoh:ai:progress", handler)
      return () => {
        ipcRenderer.removeListener("eyeoh:ai:progress", handler)
      }
    },
    onVideoOpened: (listener: (video: OpenedVideo) => void) => {
      const handler = (_e: IpcRendererEvent, video: OpenedVideo) => listener(video)
      ipcRenderer.on("eyeoh:video:opened", handler)
      return () => {
        ipcRenderer.removeListener("eyeoh:video:opened", handler)
      }
    },
  }
  contextBridge.exposeInMainWorld("eyeoh", bridge)
}
