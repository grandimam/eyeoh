import type { EffectDef } from "./library"
import type { Recipe } from "./recipes"
import type { Brand, CustomComponent } from "./components"
// What the UI can ask of the rest of the app, through window.eyeoh. The
// preload can't import this file (it runs sandboxed), so it repeats the
// channel names; a test checks they match.
import type { Edit } from "./edit"
import type { ImportProgress, VideoIndex } from "./media-index"
import type { DesignExport, ExportPreset } from "./presets"
import type { Aspect, Board, DesignSize, Page, Piece, PieceKind, PieceStatus, VideoBoard } from "./project"

export const IPC = {
  // Import a video into the session's project: the working copy, transcript,
  // shots, silences and loudness. Progress arrives on importProgress.
  importVideo: "eyeoh:video:import",
  // The import flow: pick files (any kind), import a recording (analysed:
  // transcript, shots, pauses) or any other file (copied into assets/), list
  // what's there, and make a board from an asset.
  // Projects are folders: open one, make one, reopen a recent one; its state
  // for the window; files copied in (a drop); and events as it changes.
  openFolder: "eyeoh:project:open-folder",
  newProject: "eyeoh:project:new",
  openRecent: "eyeoh:project:open-recent",
  projectState: "eyeoh:project:state",
  copyIn: "eyeoh:project:copy-in",
  listFiles: "eyeoh:project:files",
  projectBrand: "eyeoh:project:brand",
  recipes: "eyeoh:project:recipes",
  components: "eyeoh:project:components",
  chats: "eyeoh:project:chats",
  saveChats: "eyeoh:project:save-chats",
  projectChanged: "eyeoh:project:changed",
  filesChanged: "eyeoh:project:files-changed",
  recordingReady: "eyeoh:project:recording-ready",
  recordingFailed: "eyeoh:project:recording-failed",
  boardFromRecording: "eyeoh:assets:board-from-recording",
  boardFromAsset: "eyeoh:assets:board-from-asset",
  importProgress: "eyeoh:import:progress",
  // Open a file from the dialog, or one dropped on the canvas: a video
  // becomes a video board, an image a design board.
  open: "eyeoh:file:open",
  placeBoards: "eyeoh:boards:place",
  openPath: "eyeoh:file:open-path",
  probe: "eyeoh:video:probe",
  // Videos opened some other way than the dialog (the command line, the
  // self-check) before the UI was listening; taking them clears the queue.
  takeOpened: "eyeoh:video:take-opened",
  // main → UI: a video opened that way once the UI is listening.
  videoOpened: "eyeoh:video:opened",
  // Edits to a board, saved to project.json at once, and undo and redo.
  edit: "eyeoh:project:edit",
  editMany: "eyeoh:project:edit-many",
  undo: "eyeoh:project:undo",
  redo: "eyeoh:project:redo",
  // Render a board to a video file in the project's exports/ folder.
  // Progress arrives on exportProgress.
  exportBoard: "eyeoh:board:export",
  exportProgress: "eyeoh:export:progress",
  // Show an exported file in Finder (the file manager on Linux).
  showFile: "eyeoh:file:show",
  // Design boards: add one of a standard size, or remove one.
  newDesign: "eyeoh:design:new",
  // Another version of a video board in a new shape (9:16, 1:1, 4:5).
  newVersion: "eyeoh:board:version",
  newShort: "eyeoh:board:short",
  // A design changed by hand: its HTML, CSS, size or name.
  updateDesign: "eyeoh:design:update",
  // A copy of a board beside it.
  duplicateBoard: "eyeoh:board:duplicate",
  // Pages: add, rename, remove, and move a board to one.
  newPage: "eyeoh:page:new",
  renamePage: "eyeoh:page:rename",
  removePage: "eyeoh:page:remove",
  moveBoard: "eyeoh:board:move",
  // An image file dropped on a design: copied into the project.
  importImage: "eyeoh:image:import",
  removeBoard: "eyeoh:board:remove",
  keepOption: "eyeoh:board:keep-option",
  editLayer: "eyeoh:board:edit-layer",
  // The AI: whether it's set up, a request about a board, and stopping one.
  // As a request goes, aiProgress says what it's doing and shows the draft.
  aiStatus: "eyeoh:ai:status",
  ask: "eyeoh:ai:ask",
  planProduction: "eyeoh:ai:plan-production",
  stopAsking: "eyeoh:ai:stop",
  // A chat that's gone: the AI forgets its conversation.
  forgetChat: "eyeoh:ai:forget",
  rewindTask: "eyeoh:ai:rewind",
  peaks: "eyeoh:media:peaks",
  effects: "eyeoh:library:effects",
  applyEffect: "eyeoh:library:apply",
  removeEffect: "eyeoh:library:remove",
  showLibrary: "eyeoh:library:show",
  closeProject: "eyeoh:project:close",
  showProject: "eyeoh:project:show",
  forgetRecent: "eyeoh:project:forget-recent",
  deleteProject: "eyeoh:project:delete",
  channels: "eyeoh:channels",
  newChannel: "eyeoh:channels:new",
  renameChannel: "eyeoh:channels:rename",
  moveProject: "eyeoh:channels:move",
  addPieces: "eyeoh:pieces:add",
  updatePiece: "eyeoh:pieces:update",
  removePiece: "eyeoh:pieces:remove",
  openDroppedFolder: "eyeoh:project:open-dropped",
  start: "eyeoh:project:start",
  newVideo: "eyeoh:project:new-video",
  settings: "eyeoh:settings:get",
  setModel: "eyeoh:settings:model",
  setEngine: "eyeoh:settings:engine",
  setClaudeModel: "eyeoh:settings:claude-model",
  chooseProjectsDir: "eyeoh:settings:projects-dir",
  chooseRecordings: "eyeoh:project:choose",
  showProjectsHome: "eyeoh:project:show-home",
  runBoardTool: "eyeoh:tools:run",
  addFiles: "eyeoh:project:add-files",
  toolsOverview: "eyeoh:tools:overview",
  editServices: "eyeoh:tools:edit-services",
  reconnectServices: "eyeoh:tools:reconnect",
  // The agent's questions, answered from the window.
  answerAgent: "eyeoh:ai:answer",
  setApiKey: "eyeoh:ai:set-key",
  // The project's notes (the notes) and assets folder.
  projectNotes: "eyeoh:project:notes",
  openNotes: "eyeoh:project:open-notes",
  openAssets: "eyeoh:project:open-assets",
  aiProgress: "eyeoh:ai:progress",
} as const

// OpenedVideo is a file the person picked. url plays it: an eyeoh-media: URL,
// which serves only files opened this way.
export interface OpenedVideo {
  path: string
  name: string
  url: string
}

// OpenResult is a file opened: a video to import, or an image made into a
// design board.
export type OpenResult = { video: OpenedVideo } | { design: EditResult & { project: ImportedVideo["project"] } }

export interface ProjectInfo {
  name: string
  dir: string
  displayDir: string
}

// A recording in the project: a video in its folder, read in the
// background (transcript, shots, pauses) once it's there.
export interface RecordingState {
  path: string // where it is
  rel: string // its path in the folder (or where it is, outside it)
  name: string
  url: string
  sourceId?: string // once read
  info?: ProbeResult
  index?: VideoIndex // proxy and frames as eyeoh-media: URLs
  error?: string
  still?: boolean // a picture made into a video, jove's own: not one of the folder's recordings
}

// Settings: what the creator decides about jove itself.
export interface Settings {
  model: string // the AI's model, an OpenRouter id
  models: Array<{ id: string; label: string; about: string }> // the ones offered
  keySet: boolean // an OpenRouter key is kept (or in the environment)
  keyFromEnv: boolean // it comes from the environment (.env while developing)
  projectsDir: string // where new projects go, as the creator reads it
  services: { config: string; count: number } // connected services (MCP servers)
  user: string // who's at this Mac (their login name), for the sidebar's foot
  engine: Engine // who does the work
  claude: { path: string | null; model: string } // Claude Code: where it is (null: not installed), and the model asked for ("" for its own default)
}

// A channel: a creator's channel (on YouTube, say), its projects under it,
// as jove groups projects under an owner. Every project is in one; one not
// put anywhere is in the first.
export interface Channel {
  id: string
  name: string
  projects: string[] // project folders
}

// ProjectState is everything the window shows of the open project.
export interface ProjectState {
  project: ProjectInfo | null
  boards: Board[]
  pages: Page[]
  pieces: Piece[]
  recordings: RecordingState[]
  files: AssetEntry[]
  recent: RecentProject[]
  brand: Brand
  home: string // where New project makes them, for the creator to read
}

// AssetEntry is a file in the project folder: an image comes with a URL for
// its thumbnail.
export interface AssetEntry {
  path: string
  kind: "image" | "video" | "audio" | "font" | "text" | "other"
  bytes: number
  url?: string
}

// ProbeResult is what ffprobe says about a video.
export interface ProbeResult {
  durationMs: number
  width: number
  height: number
  fps: number
  videoCodec: string
  hasAudio: boolean
  sizeBytes: number
}

// ImportedVideo is a video once it's in the project: its board, and what
// jove knows about it. index's proxy and shot frames are eyeoh-media: URLs.
export interface ImportedVideo {
  project: { name: string; dir: string; displayDir: string }
  sourceId: string
  board: VideoBoard
  pages: Page[] // the project's pages, with the recording's own
  index: VideoIndex
}

// EditResult is what an edit, an undo or a redo did: the boards it changed or
// added, as they are now, and the ids of boards it removed. label says what
// the edit was; changed is false when an edit changed nothing.
export interface EditResult {
  boards: Board[]
  removed: string[]
  pages: Page[] // the project's pages, as they are now
  pieces: Piece[] // the project's pieces, as they are now
  label: string
  changed: boolean
  canUndo: boolean
  canRedo: boolean
}

// Exported is a board rendered to a file: a video, or a PNG for a design.
export interface Exported {
  file: string
  name: string
  displayPath: string // with ~ for the home folder
  kind: "video" | "image"
  width: number
  height: number
  durationMs: number // 0 for an image
  sizeBytes: number
}

// DesignChange is what a hand edit changes on a design board.
export interface DesignChange {
  html?: string
  css?: string
  name?: string
  width?: number
  height?: number
}

// ImportedImage is an image in the project, for designs to show.
export interface ImportedImage {
  url: string // eyeoh-media:
  width: number
  height: number
}

// AiStatus says whether the AI can be asked, and if not, why.
export interface AiStatus {
  ready: boolean
  model: string // what does the work, as the creator reads it: "Claude Code · opus", or OpenRouter's "anthropic/claude-opus-5.5"
  why?: string
  engine?: Engine
}

// Engine: who does jove's work. Claude Code: the creator's own, with their
// login; OpenRouter: a model through their own key.
export type Engine = "claude-code" | "openrouter"

// AskContext is what travels with a request: what's selected and where the
// playhead is.
// Something the creator pointed at to ask jove about (Point and ask): on a
// video, a spot of its frame (or a box) at a moment, or a part of its
// timeline. "This" and "here" in the request mean it.
export interface PointedAt {
  kind: "picture" | "layer" | "overlay" | "captions" | "clip" | "sound" | "stretch"
  atMs: number // ms of the cut
  toMs?: number // where it ends: a stretch, a clip, something timed
  frame?: { x: number; y: number; w?: number; h?: number } // on the output frame, fractions from the top left
  recording?: { sourceId: string; ms: number; x: number; y: number } // that spot on the recording, when it's on the picture
  id?: string // the layer's, overlay's or sound's id
  clip?: number // a clip's number, from 1
  element?: string // a layer's element there, as HTML
  label: string // what it is, as the creator sees it
}

export interface AskContext {
  point?: PointedAt | null // what the creator pointed at, if they did
  selection: { first: number; last: number } | null // words in the script
  playheadMs: number | null // in the recording
  element?: { path: string; html: string } | null // selected in a design
  chat: string // the chat it's asked in: each chat is its own conversation
  page: string | null // the page on the canvas
  piece?: string // the planned piece it's making (Make)
}

// A production: what the creator asked for in a brief, the deliverables
// jove planned for it, and how far it's got with them. It lives in the
// chat, as an entry, so it's kept with the chat: brief, then plan (nothing
// made yet; the creator picks), then made one by one, then reviewed.
export type DeliverableKind = "main" | "short" | "thumbnail" | "design" | "other"
export interface Deliverable {
  id: string
  kind: DeliverableKind
  title: string // what it is, as the creator reads it
  detail: string // what jove will do to make it
  request: string // the task jove carries out to make it
  chosen: boolean // ticked to be made
  status: "proposed" | "waiting" | "making" | "done" | "failed"
  boards?: string[] // the boards it made
  summary?: string // what jove said it did
  steps?: string[]
  error?: string
  approved?: boolean // the creator marked it good
}
export interface Production {
  id: string
  brief: string
  phase: "planning" | "proposed" | "making" | "done" | "failed"
  items: Deliverable[]
  note?: string // jove's line about the plan, or what went wrong
}
// What planning gives back: the deliverables, before anything is made.
export interface ProductionPlan {
  note: string
  items: Array<Pick<Deliverable, "kind" | "title" | "detail" | "request">>
  costUsd: number | null
}

// AskResult is a request's outcome. result is the board after it, as one
// change to undo (changed is false if nothing changed).
export interface AskResult {
  result: EditResult
  reply: string
  actions: string[]
  costUsd: number | null
  plan: PlanItem[] // the agent's plan, as it left it
  task: string | null // its checkpoints, to go back to a step (null: it changed nothing)
}

export type LayerOp =
  | { op: "add"; kind: string; atMs: number }
  | { op: "props"; layerId: string; props: Record<string, string | number> }
  | { op: "time"; layerId: string; atMs: number; durationMs: number }
  | { op: "remove"; layerId: string }

// A step of the agent's plan, as the creator sees it.
// What jove can do: its own tools, and the connected services (MCP servers).
export interface ToolsOverview {
  builtIn: Array<{ name: string; description: string }>
  services: Array<{ name: string; state: "connected" | "failed"; error?: string; tools: Array<{ name: string; description: string }> }>
  config: string // where the services are listed
}

// A chat as the project keeps it: its title and log, as the window shows them.
export interface SavedChat {
  id: string
  title: string
  log: unknown[]
  updatedAt: number
}

// A project opened before, as the projects page shows it.
export interface RecentProject {
  dir: string
  name: string
  displayDir: string
  openedAt?: number // when it was last opened
  cover?: string // a picture of it: its first recording's first frame, or an export
  videos?: number // video boards
  designs?: number // design boards
  recordings?: number
  pictures?: string[] // a few more pictures of it, for the projects page
  footageMs?: number // how long its recordings are, together
  exports?: number[] // when each of its exports was made (ms), newest first
  channel?: string // the channel it's in
  pieces?: Record<PieceStatus, number> // how many pieces are in each state
  reviewing?: Array<{ number: number; title: string; kind: PieceKind }> // pieces waiting for the creator
  doneAt?: number[] // when each done piece was approved (ms)
  deletable?: boolean // jove made it (New video, or recordings dropped on the projects page): it can go to the Trash
}

export interface PlanItem {
  text: string
  status: "pending" | "doing" | "done"
}

// A question the agent is waiting on.
export interface AgentQuestion {
  id: string
  text: string
  options: string[]
}

export interface AiProgressEvent {
  boardId: string
  step?: string // "cut 4 words"
  boards?: Board[] // drafts of the boards it's changing or made, as it goes
  plan?: PlanItem[] // its plan, when it sets or updates one
  question?: AgentQuestion | null // a question it's waiting on; null when answered
}

export interface ExportProgressEvent {
  boardId: string
  overall: number // 0 to 1
}

export interface ImportProgressEvent {
  path: string
  progress: ImportProgress
}

// EyeohBridge is window.eyeoh. It exists only on jove's own pages.
export interface EyeohBridge {
  version: string
  platform: string
  // open shows the open dialog; null when the person cancels.
  // An image goes on the given page.
  open(page?: string): Promise<OpenResult | null>
  // openPath opens a file dropped on the canvas; an image lands at at.
  openPath(path: string, page?: string, at?: { x: number; y: number }): Promise<OpenResult>
  // placeBoards moves boards on their canvas, as one step to undo.
  placeBoards(moves: Array<{ id: string; x: number; y: number }>): Promise<EditResult>
  // probe reads a video's details. Only files from openVideo.
  probe(path: string): Promise<ProbeResult>
  // importVideo brings an opened video into the project.
  importVideo(path: string): Promise<ImportedVideo>
  openFolder(): Promise<boolean>
  newProject(): Promise<boolean>
  openRecent(dir: string): Promise<void>
  projectState(): Promise<ProjectState>
  copyIn(path: string): Promise<string> // a dropped file, copied into the folder
  listFiles(): Promise<AssetEntry[]>
  projectBrand(): Promise<Brand> // from the notes, its logo a URL
  recipes(): Promise<Recipe[]> // built in, and the project's own
  components(): Promise<CustomComponent[]> // the project's own
  onProjectChanged(listener: () => void): () => void
  onFilesChanged(listener: () => void): () => void
  onRecordingReady(listener: (r: RecordingState) => void): () => void
  onRecordingFailed(listener: (r: { path: string; error: string }) => void): () => void
  // A board from an asset, on a page, where it was dropped (if it was).
  boardFromRecording(sourceId: string, page?: string, at?: { x: number; y: number }): Promise<EditResult & { project: ImportedVideo["project"] }>
  boardFromAsset(file: string, page?: string, at?: { x: number; y: number }): Promise<EditResult & { project: ImportedVideo["project"] }>
  // onImportProgress calls listener as imports go; returns a function that
  // stops listening.
  onImportProgress(listener: (e: ImportProgressEvent) => void): () => void
  // takeOpened returns the videos the main process opened on its own before
  // the UI asked, and from then on sends them to onVideoOpened listeners.
  takeOpened(): Promise<OpenedVideo[]>
  // onVideoOpened calls listener for each video the main process opens on
  // its own. It returns a function that stops listening.
  onVideoOpened(listener: (video: OpenedVideo) => void): () => void
  // edit changes a board; label says what for undo and the log.
  edit(boardId: string, edit: Edit, label: string): Promise<EditResult>
  // editMany makes several edits to a video board as one step to undo.
  editMany(boardId: string, edits: Edit[], label: string): Promise<EditResult>
  // undo and redo resolve to null when there's nothing to undo or redo.
  undo(): Promise<EditResult | null>
  redo(): Promise<EditResult | null>
  // exportBoard renders a board, a video in one of the presets;
  // onExportProgress follows it.
  exportBoard(boardId: string, preset?: ExportPreset | DesignExport): Promise<Exported>
  // newVersion adds another version of a video board in a new shape.
  newVersion(boardId: string, aspect: Aspect): Promise<EditResult>
  // newShort makes a new video from a stretch of one (all of it without
  // one) in a shape, with captions on, beside it.
  newShort(boardId: string, aspect: Aspect, range?: { fromMs: number; toMs: number }): Promise<EditResult>
  // updateDesign saves a change made by hand to a design board.
  updateDesign(boardId: string, change: DesignChange, label: string): Promise<EditResult>
  duplicateBoard(boardId: string): Promise<EditResult>
  // importImage copies a dropped image into the project, for a design.
  importImage(path: string): Promise<ImportedImage>
  // pathForFile is where a dropped file is on disk.
  pathForFile(file: File): string
  // newDesign adds a design board of a standard size to a page, starting a
  // project if there isn't one.
  newDesign(size: DesignSize, page?: string): Promise<EditResult & { project: ImportedVideo["project"] }>
  newPage(name?: string): Promise<EditResult>
  renamePage(pageId: string, name: string): Promise<EditResult>
  // removePage moves the page's boards to the page before it.
  removePage(pageId: string): Promise<EditResult>
  moveBoard(boardId: string, pageId: string): Promise<EditResult>
  // removeBoard removes a design board, as a change that can be undone.
  removeBoard(boardId: string): Promise<EditResult>
  // keepOption keeps one of a task's options and removes the others.
  keepOption(keep: string, drop: string[]): Promise<EditResult>
  // editLayer changes a video's layers: a component added at a moment, its
  // fields, its timing, or a layer removed. One step to undo each.
  editLayer(boardId: string, op: LayerOp): Promise<EditResult>
  onExportProgress(listener: (e: ExportProgressEvent) => void): () => void
  // showFile shows an exported file in Finder.
  showFile(file: string): Promise<void>
  aiStatus(): Promise<AiStatus>
  // ask sends a request about a board to the AI; onAiProgress follows it.
  ask(boardId: string, request: string, context: AskContext): Promise<AskResult>
  stopAsking(boardId: string): Promise<void>
  // Starting in one step: a project made for the recordings (named for the
  // brief), with them in it, open; a folder dropped alone opens as one.
  start(paths: string[], name: string, channel?: string): Promise<void>
  // New video: a new, empty project, open (named New video, numbered).
  newVideo(channel?: string): Promise<void> // a new, empty project (in that channel), open
  // Settings: the AI's model, the key, where projects go, the services.
  settings(): Promise<Settings>
  setModel(model: string): Promise<Settings>
  setEngine(engine: Engine): Promise<Settings> // who does the work: Claude Code, or OpenRouter
  setClaudeModel(model: string): Promise<Settings> // Claude Code's model: an alias, or "" for its own default
  chooseProjectsDir(): Promise<Settings>
  chooseRecordings(): Promise<string[]>
  // planProduction reads a brief, the recordings and the notes, and plans
  // what to make for it. It makes nothing.
  planProduction(brief: string, context: { chat: string; page: string | null }): Promise<ProductionPlan>
  forgetChat(chat: string): Promise<void>
  // rewindTask takes the boards a task changed back to how they were after
  // one of its steps (-1: before it), as an edit to undo.
  rewindTask(task: string, step: number): Promise<EditResult>
  // peaks: a recording's waveform for the timeline, a byte every 20 ms,
  // base64 ("" when it has no sound).
  peaks(sourceId: string): Promise<string>
  // The library: looks, effects and transitions, a file each (see
  // shared/library.ts); put one on a video at the playhead, take one off,
  // or show the library's folder.
  effects(): Promise<EffectDef[]>
  applyEffect(boardId: string, slug: string, atMs: number): Promise<EditResult>
  removeEffect(boardId: string, id: string): Promise<EditResult>
  showLibrary(): Promise<void>
  closeProject(): Promise<void> // back to the projects page
  showProject(dir: string): Promise<void> // a recent project's folder, in Finder
  forgetRecent(dir: string): Promise<RecentProject[]> // off the projects page (the folder stays)
  deleteProject(dir: string): Promise<RecentProject[]> // one jove made, its folder to the Trash
  // A project's pieces: planned (by the AI from a brief, or by hand), moved
  // between columns, renamed, a planned one taken off.
  addPieces(items: Array<{ title: string; kind: PieceKind; brief?: string; request?: string }>, by?: "ai" | "hand"): Promise<Piece[]>
  updatePiece(id: string, patch: { status?: PieceStatus; title?: string; brief?: string; kind?: PieceKind }): Promise<Piece[]>
  removePiece(id: string): Promise<Piece[]>
  // Channels: the projects grouped, as jove's groups.
  channels(): Promise<Channel[]>
  newChannel(name: string): Promise<Channel[]>
  renameChannel(id: string, name: string): Promise<Channel[]>
  moveProject(dir: string, channel: string): Promise<Channel[]>
  openDroppedFolder(dir: string): Promise<void> // a folder dropped on the projects page, as the project
  showProjectsHome(): Promise<void> // where New project makes them, in Finder
  // Tools: one from the registry on a board (the agent uses the same);
  // what jove can do (its tools, the connected services'); the services'
  // config; connecting to them again.
  runBoardTool(boardId: string, name: string, args: Record<string, unknown>): Promise<EditResult>
  addFiles(): Promise<string[]> // picked, copied into the folder: their paths there
  toolsOverview(): Promise<ToolsOverview>
  editServices(): Promise<void>
  reconnectServices(): Promise<ToolsOverview>
  // The project's chats, as the creator left them; dir says whose they are.
  chats(): Promise<{ dir: string; chats: SavedChat[] }>
  saveChats(dir: string, chats: SavedChat[]): Promise<void>
  answerAgent(id: string, answer: string): Promise<void>
  // setApiKey checks an OpenRouter key and keeps it, encrypted.
  setApiKey(key: string): Promise<AiStatus>
  // projectNotes says whether the notes says anything yet.
  projectNotes(): Promise<{ project: boolean; empty: boolean }>
  openNotes(): Promise<void>
  openAssets(): Promise<void>
  onAiProgress(listener: (e: AiProgressEvent) => void): () => void
}
