// The app: the chat on the left, the canvas of boards on the right, and the
// dock for whichever board is selected. See docs/design.md, "The interface".
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { atBoardTime, plays, wordsRange } from "../shared/edit"
import type { AgentQuestion, AiStatus, AssetEntry, Channel, DeliverableKind, EditResult, LayerOp, PlanItem, PointedAt, Production, SavedChat, RecentProject } from "../shared/ipc"

// AgentRun: the agent's task as it goes.
interface AgentRun {
  plan: PlanItem[]
  steps: string[]
  question: AgentQuestion | null
}
import type { VideoIndex } from "../shared/media-index"
import { DESIGN_EXPORTS, encodeFor, EXPORT_PRESETS, type DesignExport, type ExportPreset } from "../shared/presets"
import { boardDurationMs, pageOf, type Aspect, type Board as ProjectBoard, type DesignBoard, type DesignSize, type Page, type Piece, type PieceKind, type PieceStatus, type VideoBoard } from "../shared/project"
import { CanvasView, type StagePoint, type Tool } from "./CanvasView"
import { PointAsk } from "./PointAsk"
import { byPath, kindOf, parseBody } from "./design-dom"
import type { DesignEditor } from "./DesignSurface"
import { AskBar, type ChatSession } from "./AskBar"
import { Toasts } from "./Toasts"
import type { DraggedAsset } from "./drag"
import { DEFAULT_BRAND, registerComponents, type Brand } from "../shared/components"
import type { EffectDef } from "../shared/library"
import type { Edit } from "../shared/edit"
import type { SoundChange } from "./SoundPanel"
import { BUILT_IN_RECIPES, expandRecipe, type Recipe } from "../shared/recipes"
import { DesignInspector } from "./DesignInspector"
import { placeholderFor, type SelectionKind } from "./suggestions"
import { LayersPanel } from "./LayersPanel"
import { VideoLayersPanel } from "./VideoLayersPanel"
import { Dock } from "./Dock"
import { MediaPanel, type MediaProps } from "./MediaPanel"
import { PagePicker } from "./PagePicker"
import { SettingsPage } from "./SettingsPage"
import { EmptyTimeline, type AddHow, type Span, type TimelineMedia, type Transform } from "./Timeline"
import { formatBytes, formatDelta, formatTimecode } from "./format"
import type { CutPlayer } from "./player"
import { indexAt, quote } from "./script"
import { applyTheme, savedTheme, type Theme } from "./theme"
import { ExportButton, type ExportState } from "./ExportButton"
import { ChevronDown, ChevronRight, Plus, Sparkles } from "lucide-react"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/Kbd"
import { ChannelMark } from "@/components/icons"
import { Crumb, PageHeader } from "@/components/PageHeader"
import { TabBar } from "@/components/TabBar"
import { cn } from "@/lib/utils"
import { AppSidebar, type Screen } from "./design/AppSidebar"
import { HomePage } from "./design/HomePage"
import { ChannelPage } from "./design/ChannelPage"
import { PieceSheet } from "./design/PieceSheet"
import { NewChannelDialog, NewPieceDialog } from "./design/NewPieceDialog"
import { InsightsTab, SettingsTab } from "./design/ProjectTabs"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { DeleteProject } from "./DeleteProject"
import { selectedRange, stem, type Board, type Clock, type LogEntry, type WordSelection } from "./types"

export function App() {
  const bridge = window.eyeoh
  // On macOS the window has no title bar: the traffic lights sit at the top
  // left, in the Pages pill (or the Files drawer, when it's open).
  const fullScreen = useFullScreen()
  const mac = bridge?.platform === "darwin" && !fullScreen // full screen hides them
  // jove's desktop styles: the sidebar starts below the traffic lights, and
  // the tops of the window move it.
  useEffect(() => {
    if (mac) document.documentElement.dataset.desktop = "darwin"
    else delete document.documentElement.dataset.desktop
  }, [mac])
  const [boards, setBoards] = useState<Board[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [selection, setSelection] = useState<WordSelection | null>(null)
  // A stretch of the selected video picked on its timeline.
  const [range, setRange] = useState<Span | null>(null)
  useEffect(() => setRange(null), [selected])
  // Point and ask: what the creator pointed at, where on screen, and
  // whether jove is working on it.
  const [pointing, setPointing] = useState<{ boardId: string; point: PointedAt; at: { x: number; y: number }; busy: boolean } | null>(null)
  // Chats, as in Claude: each its own conversation with the AI and its own
  // log of what happened while it was open.
  const [chats, setChats] = useState<ChatSession[]>(() => [freshChat()])
  const [chat, setChat] = useState(() => chats[0]!.id)
  const chatNow = useRef(chat)
  chatNow.current = chat
  // The project the chats belong to: they're kept in its folder.
  const chatsFor = useRef<string | null>(null)
  // The project's pages, and the one on the canvas.
  const [pages, setPages] = useState<Page[]>([])
  const [page, setPage] = useState<string | null>(null)
  const [clock, setClock] = useState<Clock>({ ms: 0, sourceMs: 0, playing: false, durationMs: 0 })
  const [project, setProject] = useState<{ name: string; dir?: string; displayDir: string } | null>(null)
  const [ai, setAi] = useState<AiStatus | null>(null)
  const [theme, setTheme] = useState<Theme>(savedTheme)
  const [working, setWorking] = useState<{ boardId: string; step: string } | null>(null)
  // The agent's task as it goes: its plan, what it's done, a question it's
  // waiting on.
  const [run, setRun] = useState<AgentRun>({ plan: [], steps: [], question: null })
  const [designs, setDesigns] = useState<DesignBoard[]>([])
  const [designExport, setDesignExport] = useState<{ id: string; at: number } | null>(null)
  const [tool, setTool] = useState<Tool>("select")
  // The element selected in the selected design, and what can be done to it.
  const [designElement, setDesignElement] = useState<string | null>(null)
  // Inside the selected design: its layers are what's picked and moved,
  // rather than the board as a whole.
  const [inside, setInside] = useState(false)
  const designEditor = useRef<DesignEditor | null>(null)
  // Elements copied with ⌘C, to paste into any design.
  const clipboard = useRef<string | null>(null)
  const [editor, setEditor] = useState<DesignEditor | null>(null)
  const [layersOpen, setLayersOpen] = useState(true)
  // The folder: its recordings (read, or being read) and all its files; the
  // Files drawer (⌘B) shows them, hidden until it's wanted.
  const [recordings, setRecordings] = useState<Board[]>([])
  const recordingsRef = useRef<Board[]>([])
  recordingsRef.current = recordings
  const [files, setFiles] = useState<AssetEntry[]>([])
  // The brand every component uses, from the notes.
  const [brand, setBrand] = useState<Brand>(DEFAULT_BRAND)
  const [recipes, setRecipes] = useState<Recipe[]>(BUILT_IN_RECIPES)
  // The library: looks, effects and transitions (jove's, the creator's, the
  // project's).
  const [effectDefs, setEffectDefs] = useState<EffectDef[]>([])
  const refreshEffects = useCallback(() => {
    void bridge?.effects().then(setEffectDefs, () => {})
  }, [bridge])
  // The project's own components, known to the design surface (jove places
  // components; the creator edits them).
  const refreshComponents = useCallback(async () => {
    if (!bridge) return
    try {
      registerComponents(await bridge.components())
    } catch {
      // none
    }
  }, [bridge])
  // Options: designs one task made side by side, to keep one of.
  const [optionGroups, setOptionGroups] = useState<string[][]>([])
  // The shell, as jove's: the sidebar (folded to icons or not), the page's
  // view (the canvas, or the media), jove's panel on the right, and where
  // the canvas puts its tools (the tab row).
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("jovio.sidebar") === "folded")
  useEffect(() => localStorage.setItem("jovio.sidebar", collapsed ? "folded" : "open"), [collapsed])
  // Where you are: Home, a channel's Overview, Settings, or the open
  // project; and in a project, which of its tabs.
  const [screen, setScreen] = useState<Screen>({ kind: "home" })
  const [tab, setTab] = useState<ProjectTab>("canvas")
  const view: "canvas" | "media" | "other" = tab === "canvas" ? "canvas" : tab === "media" ? "media" : "other"
  const [pieces, setPieces] = useState<Piece[]>([])
  const [pieceOpen, setPieceOpen] = useState<string | null>(null) // a piece's sheet
  const [making, setMaking] = useState<string | null>(null) // the piece the AI is making
  const [newPiece, setNewPiece] = useState<{ open: boolean; mode: "one" | "plan" }>({ open: false, mode: "one" })
  const [channels, setChannels] = useState<Channel[]>([])
  const [newChannelOpen, setNewChannelOpen] = useState(false)
  const [user, setUser] = useState("you")
  const [askOpen, setAskOpen] = useState(true)
  const [toolSlot, setToolSlot] = useState<HTMLDivElement | null>(null)
  const [deleting, setDeleting] = useState<RecentProject | null>(null) // a project being deleted, asked first
  const [openKey, setOpenKey] = useState(0)
  const settingsOpen = screen.kind === "settings"
  const [recent, setRecent] = useState<RecentProject[]>([])
  const [home, setHome] = useState("")
  // What jove did on its own to each recording it imported, by board, until
  // dismissed.
  const players = useRef(new Map<string, CutPlayer>())
  const nextLogId = useRef(1)

  // note tells you what happened, as a toast in the corner of the canvas.
  const [toasts, setToasts] = useState<LogEntry[]>([])
  // Only what needs seeing: a problem, or a finished export (with its file
  // to show). Routine confirmations of what the creator just did don't pop up.
  const note = useCallback((entry: Omit<LogEntry, "id">) => {
    if (!entry.problem && !entry.file) return
    setToasts((ts) => [...ts, { ...entry, id: nextLogId.current++ }])
  }, [])

  // say adds to the open chat: what you asked and what the AI answered. The
  // first request names the chat.
  // addEntry adds an entry to the open chat and says which it is, to change
  // later (a production, as it goes).
  const addEntry = useCallback((entry: Omit<LogEntry, "id">): number => {
    const id = nextLogId.current++
    const chatId = chatNow.current
    setChats((cs) => cs.map((c) => (c.id === chatId ? { ...c, log: [...c.log, { ...entry, id }], updatedAt: Date.now() } : c)))
    return id
  }, [])
  // /produce in the ask box plans a production (ask is defined before it).
  const produceRef = useRef<((brief: string) => Promise<void>) | null>(null)
  // A project with nothing on its canvas yet: what's asked first is a brief.
  const projectEmpty = !!project?.dir && boards.every((b) => !b.cut) && designs.length === 0
  const emptyRef = useRef(projectEmpty)
  emptyRef.current = projectEmpty
  const patchProduction = useCallback((entryId: number, f: (p: Production) => Production) => {
    setChats((cs) => cs.map((c) => (c.log.some((e) => e.id === entryId) ? { ...c, log: c.log.map((e) => (e.id === entryId && e.production ? { ...e, production: f(e.production) } : e)) } : c)))
  }, [])

  const say = useCallback((entry: Omit<LogEntry, "id">) => {
    const id = chatNow.current
    setChats((cs) =>
      cs.map((c) =>
        c.id === id
          ? { ...c, log: [...c.log, { ...entry, id: nextLogId.current++ }], updatedAt: Date.now(), title: c.title === NEW_CHAT && entry.who === "you" ? titleFrom(entry.text) : c.title }
          : c,
      ),
    )
  }, [])

  const newChat = useCallback(() => {
    const current = chats.find((c) => c.id === chat)
    if (current && current.log.length === 0) return // already a new one
    const c = freshChat()
    setChats((cs) => [...cs, c])
    setChat(c.id)
  }, [chats, chat])

  const removeChat = useCallback(
    (id: string) => {
      void bridge?.forgetChat(id)
      const rest = chats.filter((c) => c.id !== id)
      if (rest.length === 0) {
        const c = freshChat()
        setChats([c])
        setChat(c.id)
        return
      }
      setChats(rest)
      if (id === chat) setChat([...rest].sort((a, b) => b.updatedAt - a.updatedAt)[0]!.id)
    },
    [bridge, chats, chat],
  )

  // The chats are saved with the project as they change (the empty ones
  // aren't).
  useEffect(() => {
    const dir = chatsFor.current
    if (!bridge || !dir) return
    void bridge.saveChats(dir, chats.filter((c) => c.log.length > 0)).catch(() => {})
  }, [bridge, chats])

  const update = useCallback((id: string, change: Partial<Board>) => {
    setBoards((bs) => bs.map((b) => (b.id === id ? { ...b, ...change } : b)))
  }, [])

  // The project is a folder, as a repo is for Claude Code. Its state comes
  // whole when it's opened; then the folder's changes come as they happen:
  // files added (in Finder, or dropped here), recordings read.
  const refreshFiles = useCallback(async () => {
    if (!bridge) return
    try {
      setFiles(await bridge.listFiles())
    } catch {
      // no project yet
    }
  }, [bridge])

  const loadProject = useCallback(async () => {
    if (!bridge) return
    const st = await bridge.projectState()
    // Its chats: the past ones in History, and a new one open, as Claude
    // Code starts a new session and can resume an old one.
    const saved = await Promise.resolve()
      .then(() => bridge.chats())
      .catch(() => null)
    const past = (saved?.chats ?? []).flatMap(chatFrom)
    const fresh = freshChat()
    nextLogId.current = Math.max(nextLogId.current, ...past.flatMap((c) => c.log.map((l) => l.id + 1)))
    chatsFor.current = saved?.dir ?? null
    setChats([...past, fresh])
    setChat(fresh.id)
    const recs: Board[] = st.recordings.map((r) => ({ id: r.path, video: { path: r.path, name: r.name, url: r.url }, info: r.info, index: r.index, sourceId: r.sourceId, importError: r.error, importing: r.index || r.error ? undefined : { step: "proxy", overall: 0 }, ...(r.still ? { still: true } : {}) }))
    const videos: Board[] = st.boards
      .filter((b): b is VideoBoard => b.kind === "video")
      .map((v) => {
        const rec = recs.find((r) => r.sourceId && r.sourceId === v.clips[0]?.source)
        return { id: v.id, video: rec?.video ?? { path: "", name: v.name, url: "" }, info: rec?.info, index: rec?.index, sourceId: v.clips[0]?.source ?? rec?.sourceId, cut: v, importing: rec?.index ? undefined : { step: "proxy", overall: 0 } }
      })
    setProject(st.project)
    setRecent(st.recent)
    setHome(st.home)
    setBrand(st.brand)
    void bridge.recipes().then(setRecipes, () => {})
    void refreshComponents()
    refreshEffects()
    setRecordings(recs)
    setFiles(st.files)
    setBoards(videos)
    setDesigns(st.boards.filter((b): b is DesignBoard => b.kind === "design"))
    setPages(st.pages)
    setPieces(st.pieces)
    setPage(st.pages[0]?.id ?? null)
    setSelected(null)
    setDesignElement(null)
    setInside(false)
    setSelection(null)
    setToasts([]) // notes were about the project before
  }, [bridge])

  useEffect(() => {
    if (!bridge) return
    void loadProject()
    const stops = [
      bridge.onProjectChanged(() => void loadProject()),
      bridge.onFilesChanged(() => {
        void refreshFiles()
        void bridge.projectBrand().then(setBrand, () => {})
      }),
      // A recording read: it, and every board that plays it.
      bridge.onRecordingReady((r) => {
        const rec: Board = { id: r.path, video: { path: r.path, name: r.name, url: r.url }, info: r.info, index: r.index, sourceId: r.sourceId, ...(r.still ? { still: true } : {}) }
        setRecordings((rs) => (rs.some((x) => x.id === r.path) ? rs.map((x) => (x.id === r.path ? rec : x)) : [...rs, rec]))
        setBoards((bs) => bs.map((b) => (b.sourceId && b.sourceId === r.sourceId ? { ...b, video: rec.video, info: r.info, index: r.index, importing: undefined } : b)))
      }),
      bridge.onRecordingFailed(({ path, error }) => {
        setRecordings((rs) => (rs.some((x) => x.id === path) ? rs.map((x) => (x.id === path ? { ...x, importing: undefined, importError: error } : x)) : [...rs, { id: path, video: { path, name: path.split("/").pop() ?? path, url: "" }, importError: error }]))
        note({ who: "eyeoh", text: `Couldn't read ${path.split("/").pop()}.`, detail: error, problem: true })
      }),
    ]
    return () => stops.forEach((stop) => stop())
  }, [bridge, loadProject, refreshFiles, note])

  useEffect(() => {
    void bridge?.aiStatus().then(setAi, () => {})
  }, [bridge])

  // Import and export progress.
  useEffect(() => {
    if (!bridge) return
    const stopImport = bridge.onImportProgress(({ path, progress }) => setRecordings((rs) => (rs.some((r) => r.id === path) ? rs.map((r) => (r.id === path && !r.index ? { ...r, importing: progress } : r)) : [...rs, { id: path, video: { path, name: path.split("/").pop() ?? path, url: "" }, importing: progress }])))
    const stopExport = bridge.onExportProgress(({ boardId, overall }) => {
      setBoards((bs) => bs.map((b) => (b.cut?.id === boardId && b.exporting !== undefined ? { ...b, exporting: overall } : b)))
      setDesignExport((d) => (d && d.id === boardId ? { ...d, at: overall } : d))
    })
    return () => {
      stopImport()
      stopExport()
    }
  }, [bridge])

  // The clock follows the selected board's player.
  useEffect(() => {
    if (!selected) return
    let frame = 0
    let last = ""
    const tick = () => {
      const s = players.current.get(selected)?.state()
      if (s) {
        // A tenth of a second at a time while playing; exactly while paused,
        // when only a seek moves it.
        const key = s.playing ? `${Math.floor(s.boardMs / 100)} ${Math.floor(s.sourceMs / 100)} ${s.durationMs}` : `${s.boardMs} ${s.sourceMs} ${s.durationMs}`
        if (key !== last) {
          last = key
          setClock({ ms: s.boardMs, sourceMs: s.sourceMs, playing: s.playing, durationMs: s.durationMs })
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [selected])

  // A project that opens is shown, on its canvas, where its pieces are; one
  // that closes goes back Home.
  const lastDir = useRef<string | null>(null)
  useEffect(() => {
    const dir = project?.dir ?? null
    if (dir === lastDir.current) return
    lastDir.current = dir
    setPieceOpen(null)
    if (dir) {
      setTab("canvas")
      setScreen({ kind: "project" })
    } else setScreen((sc) => (sc.kind === "project" ? { kind: "home" } : sc))
  }, [project?.dir])

  // A piece's sheet closes when you leave the canvas.
  useEffect(() => {
    if (screen.kind !== "project" || tab !== "canvas") setPieceOpen(null)
  }, [screen.kind, tab])

  // The channels, and who's at this Mac (for the sidebar's foot).
  useEffect(() => {
    if (!bridge) return
    void bridge.channels().then(setChannels, () => {})
    void bridge.settings().then((st) => setUser(st.user), () => {})
  }, [bridge])

  // N opens New piece, anywhere in the project, as jove's New task (C, jove's
  // key for it, is Point and ask on the canvas).
  useEffect(() => {
    if (screen.kind !== "project") return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof HTMLElement ? e.target : null
      if (e.key !== "n" || e.metaKey || e.ctrlKey || e.altKey || t?.isContentEditable) return
      if (t && (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.closest("[role=dialog]"))) return
      e.preventDefault()
      setNewPiece({ open: true, mode: "one" })
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [screen.kind])

  const pauseAll = () => players.current.forEach((p) => p.pause())

  const select = useCallback(
    (id: string) => {
      if (id !== selected) {
        pauseAll()
        setSelection(null)
        setDesignElement(null)
        setInside(false)
      }
      setSelected(id)
    },
    [selected],
  )

  const toggle = useCallback(() => {
    const p = selected ? players.current.get(selected) : undefined
    if (!p) return
    if (p.state().playing) p.pause()
    else {
      pauseAll()
      p.play()
    }
  }, [selected])

  const seek = useCallback((ms: number) => (selected ? players.current.get(selected)?.seek(ms) : undefined), [selected])
  const seekSource = useCallback((ms: number) => (selected ? players.current.get(selected)?.seekSource(ms) : undefined), [selected])

  const sel = boards.find((b) => b.id === selected) ?? null
  const selDesign = designs.find((d) => d.id === selected) ?? null
  const currentPage = page && pages.some((p) => p.id === page) ? page : (pages[0]?.id ?? null)

  // A selected board that leaves the page (moved, or an undo) is let go.
  useEffect(() => {
    const b = selDesign ?? sel?.cut
    if (b && currentPage && pageOf(pages, b) !== currentPage) {
      setSelected(null)
      setDesignElement(null)
    }
  }, [selDesign, sel, pages, currentPage])

  // A video on the page is selected whenever nothing else is: its timeline
  // is under the canvas, never an empty one while there's a video to show.
  // It's the last video picked on the page, or else the first.
  const lastVideo = useRef<string | null>(null)
  useEffect(() => {
    if (sel?.cut) lastVideo.current = sel.id
  }, [sel])
  useEffect(() => {
    if (sel || selDesign) return
    const onPage = boards.filter((b) => b.cut && (!currentPage || pageOf(pages, b.cut) === currentPage))
    const pick = onPage.find((b) => b.id === lastVideo.current) ?? onPage[0]
    if (pick) setSelected(pick.id)
  }, [sel, selDesign, boards, pages, currentPage])

  // showPage puts a page on the canvas, letting go of a board that isn't on it.
  const showPage = useCallback(
    (id: string) => {
      setPage(id)
      const onIt = (b: { page?: string }) => pageOf(pages, b) === id
      if (sel?.cut && !onIt(sel.cut)) setSelected(null)
      if (selDesign && !onIt(selDesign)) setSelected(null)
      setDesignElement(null)
      setSelection(null)
      players.current.forEach((p) => p.pause())
    },
    [pages, sel, selDesign],
  )


  // showBoards puts changed boards on the canvas: a video board's cut, a
  // design added or changed; and takes removed designs off it.
  const showBoards = useCallback((changed: ProjectBoard[], removed: string[]) => {
    const videos = changed.filter((b): b is VideoBoard => b.kind === "video")
    const made = changed.filter((b): b is DesignBoard => b.kind === "design")
    if (videos.length > 0 || removed.length > 0) {
      setBoards((bs) => {
        let out = bs.filter((b) => !b.cut || !removed.includes(b.cut.id)).map((b) => ({ ...b, cut: videos.find((v) => v.id === b.cut?.id) ?? b.cut }))
        // A video board that's new here is another version of a recording
        // that's open: it shares that board's video and index.
        for (const v of videos) {
          if (out.some((b) => b.cut?.id === v.id)) continue
          const plays = (b: Board) => !!b.sourceId && (v.clips.some((c) => c.source === b.sourceId) || v.clips.length === 0)
          const parent = out.find(plays) ?? recordingsRef.current.find(plays)
          if (parent) out = [...out, { ...parent, id: v.id, cut: v, exporting: undefined, importing: undefined }]
        }
        return out
      })
    }
    if (made.length > 0 || removed.length > 0) {
      setDesigns((list) => {
        let out = list.filter((d) => !removed.includes(d.id))
        for (const d of made) out = out.some((x) => x.id === d.id) ? out.map((x) => (x.id === d.id ? d : x)) : [...out, d]
        return out
      })
    }
    if (removed.length > 0) setSelected((s) => (s && removed.includes(s) ? null : s))
  }, [])

  // applied shows what an edit, an undo or a redo changed, pages too.
  const applied = useCallback(
    (r: EditResult) => {
      showBoards(r.boards, r.removed)
      setPages(r.pages)
      if (r.pieces) setPieces(r.pieces)
      setPage((p) => (p && r.pages.some((x) => x.id === p) ? p : (r.pages[0]?.id ?? null)))
    },
    [showBoards],
  )

  const pageAction = useCallback(
    async (what: "new" | "rename" | "remove" | "move", a?: string, b?: string) => {
      if (!bridge || working) return
      try {
        const before = new Set(pages.map((p) => p.id))
        const r = what === "new" ? await bridge.newPage() : what === "rename" ? await bridge.renamePage(a!, b!) : what === "remove" ? await bridge.removePage(a!) : await bridge.moveBoard(a!, b!)
        applied(r)
        if (what === "new") {
          const made = r.pages.find((p) => !before.has(p.id))
          if (made) showPage(made.id)
        }
        if (what === "move") note({ who: "you", text: `Moved it to ${r.pages.find((p) => p.id === b)?.name ?? "another page"}.` })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't change the pages.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, pages, applied, showPage, note],
  )

  // Back to the window: the folder (or the library) may have changed while
  // jove was away.
  useEffect(() => {
    const focus = () => {
      void refreshFiles()
      refreshEffects()
    }
    window.addEventListener("focus", focus)
    return () => window.removeEventListener("focus", focus)
  }, [refreshFiles])

  // editLayer changes the selected video's layers by hand: one step each.
  const editLayer = useCallback(
    async (op: LayerOp) => {
      if (!bridge || !sel?.cut || working) return
      try {
        applied(await bridge.editLayer(sel.cut.id, op))
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't change the layer.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // Insert: a component into the selected design (going inside it first,
  // so its editor is there), or over the selected video at the playhead.
  // keepOption keeps one option of a task and removes the others.
  const keepOption = useCallback(
    async (id: string) => {
      const group = optionGroups.find((g) => g.includes(id))
      if (!bridge || !group) return
      try {
        applied(await bridge.keepOption(id, group.filter((x) => x !== id)))
        setOptionGroups((gs) => gs.filter((g) => g !== group))
        setSelected(id)
        note({ who: "you", text: `Kept ${designs.find((d) => d.id === id)?.name ?? "that one"}.`, detail: `${group.length - 1} other ${group.length === 2 ? "option" : "options"} removed · ⌘Z brings them back` })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't keep that one.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, optionGroups, designs, applied, note],
  )

  // changeSound sets the selected video's volume, music or fades: one step.
  const changeSound = useCallback(
    async (change: SoundChange) => {
      if (!bridge || !sel?.cut || working) return
      try {
        const edits: Edit[] = []
        if (change.volume !== undefined || change.music !== undefined) edits.push({ kind: "audio", ...(change.volume !== undefined ? { volume: change.volume } : {}), ...(change.music !== undefined ? { music: change.music } : {}) })
        if (change.fadeIn !== undefined || change.fadeOut !== undefined) edits.push({ kind: "fade", ...(change.fadeIn !== undefined ? { inMs: change.fadeIn } : {}), ...(change.fadeOut !== undefined ? { outMs: change.fadeOut } : {}) })
        if (edits.length) applied(await bridge.editMany(sel.cut.id, edits, change.music !== undefined ? (change.music ? `music: ${change.music.file}` : "no music") : change.volume !== undefined ? `volume ${change.volume}%` : "fades"))
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't change the sound.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // The Text and Shape tools work inside a design: picking one with a design
  // selected goes inside it.
  useEffect(() => {
    if ((tool === "text" || tool === "shape") && selDesign) setInside(true)
  }, [tool, selDesign])

  // Open a folder as the project.
  const open = useCallback(async () => {
    if (!bridge) return
    try {
      await bridge.openFolder()
    } catch (e) {
      note({ who: "eyeoh", text: "Couldn't open that folder.", detail: cleanError(e), problem: true })
    }
  }, [bridge, note])

  // Files dropped on the window, from Finder: copied into the folder (a
  // recording is then read in the background).
  const dropFiles = useCallback(
    async (dropped: File[]) => {
      if (!bridge) return
      for (const f of dropped) {
        try {
          const rel = await bridge.copyIn(bridge.pathForFile(f))
          note({ who: "eyeoh", text: `Added ${rel} to the project.`, detail: isVideo(rel) ? "a recording: jove is reading it" : undefined })
        } catch (e) {
          note({ who: "eyeoh", text: `Couldn't add ${f.name}.`, detail: cleanError(e), problem: true })
        }
      }
    },
    [bridge, note],
  )

  // useAsset makes a board of an asset, where it was dropped on the canvas
  // (or the next free spot): a recording as a video board, an image as a
  // design. Undoable.
  const useAsset = useCallback(
    async (asset: DraggedAsset, at?: { x: number; y: number }) => {
      if (!bridge) return
      try {
        const r = asset.kind === "recording" ? await bridge.boardFromRecording(asset.sourceId, currentPage ?? undefined, at) : await bridge.boardFromAsset(asset.path, currentPage ?? undefined, at)
        setProject(r.project)
        applied(r)
        const made = r.boards[0]
        if (made) {
          setPage(made.page ?? null)
          setSelected(made.id)
        }
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't put that on the canvas.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, currentPage, applied, note],
  )

  // The AI's progress: what it's doing, and the boards as it changes them.
  useEffect(() => {
    if (!bridge) return
    return bridge.onAiProgress(({ boardId, step, boards: drafts, plan, question }) => {
      if (step) {
        setWorking((w) => (w && w.boardId === boardId ? { ...w, step } : w))
        if (step !== "thinking" && step !== "reading the project") setRun((r) => ({ ...r, steps: r.steps.at(-1) === step ? r.steps : [...r.steps, step] }))
      }
      if (plan) setRun((r) => ({ ...r, plan }))
      if (question !== undefined) setRun((r) => ({ ...r, question }))
      if (drafts) showBoards(drafts, [])
    })
  }, [bridge, showBoards])

  // editWords cuts the selected words, or restores them.
  const editWords = useCallback(
    async (kind: "cut" | "restore") => {
      if (!bridge || !sel?.cut || !sel.index || !sel.sourceId || !selection || working) return
      const [from, to] = selectedRange(selection)
      const words = sel.index.words
      const { inMs, outMs } = wordsRange(words, from, to, sel.index.durationMs)
      const said = quote(words.slice(from, to + 1))
      const before = boardDurationMs(sel.cut)
      try {
        const r = await bridge.edit(sel.cut.id, { kind, source: sel.sourceId, inMs, outMs }, `${kind} “${said}”`)
        setSelection(null)
        if (!r.changed) return
        applied(r)
        const after = boardDurationMs(videoIn(r) ?? sel.cut)
        note({ who: "you", text: `${kind === "cut" ? "Cut" : "Restored"} “${said}”.`, detail: `${formatDelta(after - before)} · now ${formatTimecode(after).join("")}` })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't ${kind} that.`, detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, selection, working, applied, note],
  )

  const setCaptions = useCallback(
    async (enabled: boolean) => {
      if (!bridge || !sel?.cut || working) return
      try {
        const r = await bridge.edit(sel.cut.id, { kind: "captions", enabled }, enabled ? "captions on" : "captions off")
        if (!r.changed) return
        applied(r)
        note({ who: "you", text: enabled ? "Turned captions on." : "Turned captions off." })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't change the captions.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // ask sends a request to the AI about the selected board, with the
  // selected words and the playhead. The board changes as the AI works; if
  // it fails or is stopped, the board goes back to how it was.
  const ask = useCallback(
    async (request: string, about?: ProjectBoard, point?: PointedAt) => {
      // About a board named, or what's selected; with nothing selected, the
      // AI makes new boards.
      const target: ProjectBoard | null = about ?? sel?.cut ?? selDesign ?? null
      if (!bridge || working) return
      // In an empty project, the first thing asked is the brief: planned,
      // as a production (nothing made until the creator says).
      if (emptyRef.current && !request.trim().startsWith("/")) return void produceRef.current?.(request.trim())
      const produce = /^\/produce\b\s*([\s\S]*)$/.exec(request.trim())
      if (produce) {
        if (produce[1]!.trim()) void produceRef.current?.(produce[1]!.trim())
        else say({ who: "eyeoh", text: "Say what we're making after /produce: “/produce this week's video, two Shorts and three thumbnails”." })
        return
      }
      const designsBefore = designs
      const range = !about && sel && selection ? selectedRange(selection) : null
      say({ who: "you", text: request })
      // /name runs a recipe: its words are the task.
      const task = expandRecipe(request, recipes) ?? request
      setRun({ plan: [], steps: [], question: null })
      setWorking({ boardId: target?.id ?? "", step: target ? "reading the board" : "thinking" })
      try {
        const el = !about && selDesign && designElement ? byPath(parseBody(selDesign.html), designElement) : null
        const r = await bridge.ask(target?.id ?? "", task, { selection: range ? { first: range[0], last: range[1] } : null, playheadMs: sel && !about ? clock.sourceMs : null, element: el && designElement ? { path: designElement, html: el.outerHTML } : null, chat, page: currentPage, ...(point ? { point } : {}) })
        applied(r.result)
        // Boards it made on another page: go there to see them.
        const made = r.result.boards.find((b) => b.kind === "design" && !designsBefore.some((d) => d.id === b.id))
        const where = made ? pageOf(r.result.pages, made) : null
        if (where && where !== currentPage) showPage(where)
        if (made && !target) setSelected(made.id) // what it made, to see
        // Several designs at once are options: keep one, the rest go.
        const madeAll = r.result.boards.filter((b) => b.kind === "design" && !designsBefore.some((d) => d.id === b.id)).map((b) => b.id)
        if (madeAll.length >= 2) setOptionGroups((g) => [...g, madeAll])
        setSelection(null)
        say({ who: "eyeoh", text: r.reply, detail: changes(target, r.result, designsBefore, r.costUsd), plan: r.plan.length > 0 ? r.plan : undefined, steps: r.actions.length > 0 ? r.actions : undefined, task: r.task ?? undefined })
      } catch (e) {
        // Put back what the drafts changed.
        if (target?.kind === "video") setBoards((bs) => bs.map((b) => (b.cut?.id === target.id ? { ...b, cut: target } : b)))
        setDesigns(designsBefore)
        const message = cleanError(e)
        say(message === "stopped" ? { who: "eyeoh", text: "Stopped. Nothing changed." } : { who: "eyeoh", text: "That didn't work.", detail: message, problem: true })
      } finally {
        setWorking(null)
        // It may have saved a recipe, or changed the brand.
        void bridge.recipes().then(setRecipes, () => {})
        void bridge.projectBrand().then(setBrand, () => {})
        void refreshComponents()
        refreshEffects()
      }
    },
    [bridge, sel, selDesign, designElement, designs, working, selection, clock.sourceMs, chat, currentPage, applied, say, recipes],
  )

  // A production: the creator's brief, planned by jove (nothing made), the
  // deliverables they pick made one by one as new boards, then reviewed. It
  // all lives in a chat entry.
  // planPieces: a brief, planned by the AI into pieces, shown on the canvas
  // as empty frames (planned: nothing's made until the creator says Make).
  const planPieces = useCallback(
    async (brief: string, fromChat: boolean) => {
      if (!bridge || working || !project?.dir) throw new Error("the AI is busy")
      if (fromChat) say({ who: "you", text: brief })
      setRun({ plan: [], steps: [], question: null })
      setWorking({ boardId: "plan", step: "planning the pieces" })
      try {
        const plan = await bridge.planProduction(brief, { chat, page: currentPage })
        const list = await bridge.addPieces(
          plan.items.map((it) => ({ title: it.title, kind: KIND_OF[it.kind], brief: it.detail, request: it.request })),
          "ai",
        )
        setPieces(list)
        const n = plan.items.length
        say({ who: "eyeoh", text: `${plan.note ? `${plan.note} ` : ""}I planned ${n === 1 ? "a piece" : `${n} pieces`}: ${n === 1 ? "it's" : "they're"} on the canvas, where I'll make ${n === 1 ? "it" : "them"}. Say Make on the ones you want.` })
        setTab("canvas")
      } catch (e) {
        const m = cleanError(e)
        if (!fromChat) throw new Error(m)
        say({ who: "eyeoh", text: m === "stopped" ? "Stopped." : `Couldn't plan it: ${m}`, problem: m !== "stopped" })
      } finally {
        setWorking(null)
      }
    },
    [bridge, working, project?.dir, chat, currentPage, say],
  )
  const startProduction = useCallback((brief: string) => planPieces(brief, true).catch(() => {}), [planPieces])

  // makePiece: the AI makes a planned piece, from its brief: the board it
  // makes is the piece's, in review when it's done.
  const makePiece = useCallback(
    async (x: Piece) => {
      if (!bridge || working || !ai?.ready) return false
      setMaking(x.id)
      setPieces((ps) => ps.map((q) => (q.id === x.id ? { ...q, status: "making" } : q)))
      setRun({ plan: [], steps: [], question: null })
      setWorking({ boardId: "", step: `making #${x.number} ${x.title}` })
      try {
        const r = await bridge.ask("", pieceRequest(x), { selection: null, playheadMs: null, element: null, chat, page: currentPage, piece: x.id })
        applied(r.result)
        say({ who: "eyeoh", text: r.reply ? `#${x.number} ${x.title}: ${r.reply}` : `Made #${x.number} ${x.title}. It's in review.` })
        return true
      } catch (e) {
        const m = cleanError(e)
        note({ who: "eyeoh", text: `Couldn't make #${x.number}.`, detail: m, problem: m !== "stopped" })
        return false
      } finally {
        setWorking(null)
        setMaking(null)
        void bridge.projectState().then((st) => setPieces(st.pieces), () => {})
      }
    },
    [bridge, working, ai?.ready, chat, currentPage, applied, say, note],
  )
  // makeAll: every planned piece, one after another (stopping stops them).
  const makeAll = useCallback(async () => {
    for (const x of pieces.filter((q) => q.status === "planned")) {
      if (!(await makePiece(x))) break
    }
  }, [pieces, makePiece])
  const updatePiece = useCallback(
    async (id: string, patch: { status?: PieceStatus; brief?: string }) => {
      if (!bridge) return
      try {
        setPieces(await bridge.updatePiece(id, patch))
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't change that piece.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, note],
  )
  // The pieces, as the canvas shows them: on their boards' labels, and the
  // ones with nothing made yet as frames where they'll be made.
  const canvasPieces = useMemo(() => {
    const byBoard: Record<string, Piece> = {}
    for (const x of pieces) if (x.board) byBoard[x.board] = x
    return {
      byBoard,
      planned: pieces.filter((x) => !x.board && (x.status === "planned" || x.status === "making")),
      making,
      cantMake: !ai?.ready ? "Set up the AI in Settings first" : working ? "jove is busy: Make when it's done" : null,
      onOpen: (x: Piece) => setPieceOpen(x.id),
      onMake: (x: Piece) => void makePiece(x),
      onApprove: (x: Piece) => void updatePiece(x.id, { status: "done" }),
    }
  }, [pieces, making, ai?.ready, working, makePiece, updatePiece])
  const plannedCount = canvasPieces.planned.filter((x) => x.status === "planned").length

  produceRef.current = startProduction

  // Starting in one step from the projects page: the project made for the
  // recordings (named for the brief), and once they're read, the brief
  // planned, as if said on the project's home.
  const [pendingBrief, setPendingBrief] = useState<string | null>(null)
  const startNew = useCallback(
    async (paths: string[], brief: string, channel?: string) => {
      if (!bridge) return
      setPendingBrief(brief.trim() || null)
      try {
        await bridge.start(paths, projectNameFor(brief, paths), channel)
      } catch (e) {
        setPendingBrief(null)
        note({ who: "eyeoh", text: "Couldn't start that.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, note],
  )
  useEffect(() => {
    if (!pendingBrief || !project?.dir || working) return
    const mine = recordings.filter((r) => !r.still)
    if (mine.length === 0 || mine.some((r) => !r.index && !r.importError) || !mine.some((r) => r.index)) return
    const brief = pendingBrief
    setPendingBrief(null)
    void startProduction(brief)
  }, [pendingBrief, project?.dir, working, recordings, startProduction])

  // makeProduction makes the deliverables picked, in order, each as its own
  // task in the production's chat (so later ones know the earlier ones), and
  // shows each as it's made.
  const makeProduction = useCallback(
    async (entryId: number) => {
      const prod = chats.flatMap((c) => c.log).find((e) => e.id === entryId)?.production
      if (!bridge || working || !prod) return
      const todo = prod.items.filter((i) => i.chosen && i.status !== "done")
      patchProduction(entryId, (p) => ({ ...p, phase: "making", items: p.items.map((i) => (todo.some((t) => t.id === i.id) ? { ...i, status: "waiting", error: undefined } : i)) }))
      for (const item of todo) {
        patchProduction(entryId, (p) => ({ ...p, items: p.items.map((i) => (i.id === item.id ? { ...i, status: "making" } : i)) }))
        setRun({ plan: [], steps: [], question: null })
        setWorking({ boardId: "", step: `making ${item.title}` })
        try {
          const request = `This is one deliverable of a production. The brief: "${prod.brief}"\nMake: ${item.title}. ${item.request}\nMake it as new boards, named for what they are, and change nothing else.`
          const r = await bridge.ask("", request, { selection: null, playheadMs: null, element: null, chat, page: currentPage })
          applied(r.result)
          const made = r.result.boards.map((b) => b.id)
          patchProduction(entryId, (p) => ({ ...p, items: p.items.map((i) => (i.id === item.id ? { ...i, status: made.length > 0 ? "done" : "failed", boards: made, summary: r.reply, steps: r.actions, ...(made.length === 0 ? { error: r.reply || "It made nothing." } : {}) } : i)) }))
          if (made[0]) setSelected(made[0])
        } catch (e) {
          const m = cleanError(e)
          patchProduction(entryId, (p) => ({ ...p, items: p.items.map((i) => (i.id === item.id ? { ...i, status: "failed", error: m === "stopped" ? "Stopped." : m } : i.status === "waiting" && m === "stopped" ? { ...i, status: "proposed" } : i)) }))
          if (m === "stopped") break
        } finally {
          setWorking(null)
        }
      }
      patchProduction(entryId, (p) => ({ ...p, phase: p.items.some((i) => i.status === "waiting") ? "proposed" : "done" }))
    },
    [bridge, working, chats, chat, currentPage, applied, patchProduction],
  )

  // The production's review: show a deliverable on the canvas, mark it good.
  const showDeliverable = useCallback(
    (boardIds: string[]) => {
      const id = boardIds.find((b) => boards.some((x) => x.cut?.id === b) || designs.some((d) => d.id === b))
      if (!id) return
      const board = boards.find((x) => x.cut?.id === id)?.cut ?? designs.find((d) => d.id === id)
      const where = board ? pageOf(pages, board) : null
      if (where && where !== currentPage) showPage(where)
      setSelected(id)
    },
    [boards, designs, pages, currentPage, showPage],
  )
  // A piece, on the canvas: the Canvas tab, its page, it selected.
  const pieceOnCanvas = useCallback(
    (x: Piece) => {
      if (!x.board) return
      setTab("canvas")
      showDeliverable([x.board])
    },
    [showDeliverable],
  )

  const removeEffect = useCallback(
    async (id: string) => {
      if (!bridge || !sel?.cut) return
      try {
        applied(await bridge.removeEffect(sel.cut.id, id))
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't remove that.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, applied, note],
  )

  // boardTool runs a registry tool on the selected video, from a button: the
  // same tool the agent uses.
  const boardTool = useCallback(
    async (name: string, args: Record<string, unknown>): Promise<void> => {
      if (!bridge || !sel?.cut || working) return
      try {
        applied(await bridge.runBoardTool(sel.cut.id, name, args))
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't do that.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // What can go into the selected video, from the project: its recordings
  // (not pictures jove made into clips), pictures, sounds, other videos and
  // designs.
  const timelineMedia = useMemo<TimelineMedia>(() => {
    const inFolder = files.filter((f) => !f.path.startsWith("exports/"))
    return {
      recordings: recordings.filter((r) => r.sourceId && r.index && !r.still).map((r) => ({ ref: r.sourceId!, name: stem(r.video.name), frame: r.index!.shots[0]?.frame, durationMs: r.index!.durationMs })),
      pictures: inFolder.filter((f) => f.kind === "image" && f.url).map((f) => ({ ref: f.path, name: f.path.split("/").pop() ?? f.path, url: f.url! })),
      sounds: inFolder.filter((f) => f.kind === "audio").map((f) => ({ ref: f.path, name: f.path.split("/").pop() ?? f.path })),
      videos: boards.filter((b) => b.cut && b.cut.id !== sel?.cut?.id).map((b) => ({ ref: `board:${b.cut!.id}`, name: b.cut!.name })),
      designs: designs.map((d) => ({ ref: `design:${d.id}`, name: d.name })),
    }
  }, [files, recordings, boards, designs, sel?.cut?.id])

  // addToVideo puts something into the selected video at a moment: in
  // sequence, on top (over the stretch, if one is picked and the moment is
  // in it), or as a sound.
  const addToVideo = useCallback(
    async (how: AddHow, ref: string, atMs: number, durationMs?: number) => {
      if (how === "clip") {
        if (ref.startsWith("board:")) await boardTool("insert_video", { video: ref.slice("board:".length), at_ms: atMs })
        else await boardTool("insert_clip", { recording: ref, at_ms: atMs })
      } else if (how === "top") {
        const over = range && atMs >= range.fromMs && atMs < range.toMs ? range : null
        await boardTool("add_overlay", { recording: ref, at_ms: over ? over.fromMs : atMs, place: "full", ...(over ? { duration_ms: over.toMs - over.fromMs } : durationMs ? { duration_ms: durationMs } : {}) })
      } else {
        await boardTool("add_sound", { file: ref, at_ms: atMs })
      }
    },
    [boardTool, range],
  )

  // transform makes a new video from the selected one: a shape (of a
  // stretch, or all of it) by hand, or something jove works out.
  const transform = useCallback(
    async (t: Transform) => {
      const base = sel?.cut
      if (!bridge || !base || working) return
      if (t.kind === "ask") return void ask(t.request, base)
      try {
        const r = await bridge.newShort(base.id, t.aspect, t.range)
        applied(r)
        const made = r.boards[0]
        if (made) {
          setSelected(made.id)
          setSelection(null)
          note({ who: "you", text: `Made ${made.name}.`, detail: t.range ? `${((t.range.toMs - t.range.fromMs) / 1000).toFixed(1)} s of ${base.name}, ${t.aspect}` : `${base.name} in ${t.aspect}` })
        }
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't make that.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note, ask],
  )

  // pointAt: something pointed at on a video's frame (Point and ask): the
  // board selected and paused there, and the box opened at the spot, with
  // what's under it named.
  const pointAt = useCallback(
    (boardId: string, sp: StagePoint) => {
      const b = boards.find((x) => x.cut?.id === boardId)
      if (!b?.cut || working) return
      setSelected(b.id)
      const player = players.current.get(b.id)
      player?.pause()
      const st = player?.state()
      const atMs = Math.round(st?.boardMs ?? 0)
      const name = (id: string) => stem(recordings.find((r) => r.sourceId === id)?.video.name ?? "")
      let point: PointedAt
      if (sp.hit.kind === "overlay") {
        const o = b.cut.overlays.find((x) => x.id === sp.hit.id)
        point = { kind: "overlay", id: sp.hit.id, atMs, ...(o ? { toMs: o.atMs + o.durationMs } : {}), frame: sp.frame, label: `${o ? name(o.source) || "what's on top" : "what's on top"}, on top at ${formatTimecode(atMs)[0]}` }
      } else if (sp.hit.kind === "layer") {
        const l = b.cut.layers.find((x) => x.id === sp.hit.id)
        point = { kind: "layer", id: sp.hit.id, atMs, ...(l ? { toMs: l.atMs + l.durationMs } : {}), frame: sp.frame, ...(sp.hit.element ? { element: sp.hit.element } : {}), label: sp.hit.text ? `“${sp.hit.text}” at ${formatTimecode(atMs)[0]}` : `the layer at ${formatTimecode(atMs)[0]}` }
      } else if (sp.hit.kind === "captions") {
        point = { kind: "captions", atMs, frame: sp.frame, label: `the captions at ${formatTimecode(atMs)[0]}` }
      } else {
        const playing = b.cut.clips.length > 0 ? atBoardTime(b.cut.clips, atMs) : null
        const clip = playing ? b.cut.clips[playing.clip] : undefined
        point = { kind: "picture", atMs, frame: sp.frame, ...(clip && playing && sp.recording ? { recording: { sourceId: clip.source, ms: Math.round(playing.sourceMs), x: sp.recording.x, y: sp.recording.y } } : {}), label: `${sp.frame.w ? "this part of the picture" : "here in the picture"} at ${formatTimecode(atMs)[0]}` }
      }
      setPointing({ boardId, point, at: sp.client, busy: false })
    },
    [boards, working, recordings],
  )

  // askPointed sends what the creator said about what they pointed at.
  const askPointed = useCallback(
    async (text: string) => {
      const p = pointing
      const board = p ? boards.find((x) => x.cut?.id === p.boardId)?.cut : undefined
      if (!p || !board) return
      setPointing({ ...p, busy: true })
      try {
        await ask(text, board, p.point)
      } finally {
        setPointing(null)
      }
    },
    [pointing, boards, ask],
  )

  // rewind goes back to a step of a task the agent did (-1: before it).
  const rewind = useCallback(
    async (task: string, step: number, label: string) => {
      if (!bridge || working) return
      try {
        applied(await bridge.rewindTask(task, step))
        say({ who: "eyeoh", text: step < 0 ? "Went back to before that task. ⌘Z takes it back." : `Went back to after "${label}". ⌘Z takes it back.` })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't go back to that step.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, applied, say, note],
  )

  const newDesign = useCallback(
    async (size: DesignSize) => {
      if (!bridge || working) return
      try {
        const r = await bridge.newDesign(size, currentPage ?? undefined)
        applied(r)
        setProject(r.project)
        const made = r.boards[0]
        if (made) {
          setSelected(made.id)
          setSelection(null)
          note({ who: "you", text: `Made ${made.name}.` })
        }
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't make the board.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, currentPage, applied, note],
  )

  const newVersion = useCallback(
    async (aspect: Aspect, of?: VideoBoard) => {
      const base = of ?? sel?.cut
      if (!bridge || !base || working) return
      try {
        const r = await bridge.newVersion(base.id, aspect)
        applied(r)
        const made = r.boards[0]
        if (made) {
          setSelected(made.id)
          setSelection(null)
          note({ who: "you", text: `Made ${made.name}.` })
        }
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't make the version.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // reframe moves a fill's crop, from a drag on the stage.
  const reframe = useCallback(
    async (boardId: string, x: number, y: number) => {
      if (!bridge || working) return
      try {
        const r = await bridge.edit(boardId, { kind: "framing", x, y }, "move the crop")
        if (r.changed) applied(r)
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't move the crop.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, applied, note],
  )

  const setFraming = useCallback(
    async (mode: "fill" | "fit") => {
      if (!bridge || !sel?.cut || working) return
      try {
        const r = await bridge.edit(sel.cut.id, { kind: "framing", mode }, mode === "fill" ? "fill the frame" : "fit the whole picture")
        if (!r.changed) return
        applied(r)
        note({ who: "you", text: mode === "fill" ? "Filled the frame." : "Fitted the whole picture." })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't change the framing.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // zoomAt adds a zoom on a point of the recording, at the playhead, from a
  // click with the zoom tool.
  const zoomAt = useCallback(
    async (boardId: string, x: number, y: number) => {
      const uiBoard = boards.find((b) => b.cut?.id === boardId)
      if (!bridge || !uiBoard || working) return
      const at = players.current.get(uiBoard.id)?.state().boardMs ?? 0
      try {
        const r = await bridge.edit(boardId, { kind: "add_zoom", atMs: Math.max(0, Math.round(at)), durationMs: 2000, x, y, scale: 2 }, "zoom in")
        if (!r.changed) return
        applied(r)
        note({ who: "you", text: `Zoomed in at ${formatTimecode(at)[0]}.`, detail: "2× for 2 s" })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't add the zoom.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, boards, working, applied, note],
  )

  const removeZoom = useCallback(
    async (id: string) => {
      if (!bridge || !sel?.cut || working) return
      try {
        const r = await bridge.edit(sel.cut.id, { kind: "remove_zoom", id }, "remove a zoom")
        if (r.changed) applied(r)
        note({ who: "you", text: "Removed a zoom." })
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't remove the zoom.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, sel, working, applied, note],
  )

  // saveDesign saves a hand edit to a design: one step to undo, not logged.
  const saveDesign = useCallback(
    async (boardId: string, change: { html?: string; css?: string; name?: string; width?: number; height?: number }, label: string) => {
      if (!bridge) return
      try {
        applied(await bridge.updateDesign(boardId, change, label))
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't save that change.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, applied, note],
  )

  // placeImage copies a dropped image into the project and puts it on the
  // design where it landed.
  const placeImage = useCallback(
    async (boardId: string, file: File, at: { x: number; y: number }) => {
      if (!bridge || boardId !== selected) return
      try {
        const img = await bridge.importImage(bridge.pathForFile(file))
        designEditor.current?.insertImage(img.url, img.width, img.height, at)
        note({ who: "you", text: `Placed ${file.name}.` })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't place ${file.name}.`, detail: cleanError(e), problem: true })
      }
    },
    [bridge, selected, note],
  )

  const duplicate = useCallback(
    async (boardId: string) => {
      if (!bridge || working) return
      try {
        const r = await bridge.duplicateBoard(boardId)
        applied(r)
        const made = r.boards[0]
        if (made) {
          setSelected(made.id)
          setDesignElement(null)
          note({ who: "you", text: `Made ${made.name}.` })
        }
      } catch (e) {
        note({ who: "eyeoh", text: "Couldn't duplicate it.", detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, applied, note],
  )

  const removeVersion = useCallback(
    async (b: VideoBoard) => {
      if (!bridge || working) return
      try {
        applied(await bridge.removeBoard(b.id))
        note({ who: "you", text: `Removed ${b.name}.` })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't remove ${b.name}.`, detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, applied, note],
  )

  const removeDesign = useCallback(
    async (d: DesignBoard) => {
      if (!bridge || working) return
      try {
        applied(await bridge.removeBoard(d.id))
        note({ who: "you", text: `Removed ${d.name}.` })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't remove ${d.name}.`, detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, applied, note],
  )

  const stop = useCallback(() => {
    if (working) void bridge?.stopAsking(working.boardId)
  }, [bridge, working])

  const history = useCallback(
    async (which: "undo" | "redo") => {
      if (!bridge || working) return
      try {
        const r = await (which === "undo" ? bridge.undo() : bridge.redo())
        if (!r) return
        applied(r)
        setSelection(null)
        const v = videoIn(r)
        note({ who: "you", text: `${which === "undo" ? "Undid" : "Redid"} ${r.label}.`, ...(v ? { detail: `now ${formatTimecode(boardDurationMs(v)).join("")}` } : {}) })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't ${which}.`, detail: cleanError(e), problem: true })
      }
    },
    [bridge, working, applied, note],
  )

  const exportBoard = useCallback(async (preset: string = "full") => {
    if (bridge && selDesign && !designExport) {
      const d = selDesign
      setDesignExport({ id: d.id, at: 0 })
      try {
        const r = await bridge.exportBoard(d.id, (preset in DESIGN_EXPORTS ? preset : "png") as DesignExport)
        note({ who: "eyeoh", text: `Exported ${r.name}.`, detail: `${r.width}×${r.height} · ${formatBytes(r.sizeBytes)}`, file: r.file })
      } catch (e) {
        note({ who: "eyeoh", text: `Couldn't export ${d.name}.`, detail: cleanError(e), problem: true })
      } finally {
        setDesignExport(null)
      }
      return
    }
    if (!bridge || !sel?.cut || sel.exporting !== undefined) return
    const { id, cut } = sel
    update(id, { exporting: 0 })
    try {
      const r = await bridge.exportBoard(cut.id, (preset in EXPORT_PRESETS ? preset : "full") as ExportPreset)
      note({ who: "eyeoh", text: `Exported ${r.name}.`, detail: `${formatTimecode(r.durationMs).join("")} · ${r.width}×${r.height} · ${formatBytes(r.sizeBytes)}`, file: r.file })
    } catch (e) {
      note({ who: "eyeoh", text: `Couldn't export ${cut.name}.`, detail: cleanError(e), problem: true })
    } finally {
      update(id, { exporting: undefined })
    }
  }, [bridge, sel, selDesign, designExport, update, note])

  // The keyboard, except while typing: space plays and pauses, ⌫ cuts or
  // restores the selected words, ⌘Z undoes, ⇧⌘Z redoes, esc lets go.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      if (e.code === "Space" && !mod) {
        e.preventDefault()
        if (!e.repeat) toggle()
      } else if (mod && (key === "z" || key === "y")) {
        e.preventDefault()
        void history(key === "y" || e.shiftKey ? "redo" : "undo")
      } else if ((e.key === "Backspace" || e.key === "Delete") && selection && sel?.cut && sel.index) {
        e.preventDefault()
        const [from, to] = selectedRange(selection)
        const clips = sel.cut.clips
        const anyKept = sel.index.words.slice(from, to + 1).some((w) => plays(clips, sel.sourceId ?? "", (w.startMs + w.endMs) / 2))
        void editWords(anyKept ? "cut" : "restore")
      } else if (mod && key === "b") {
        // The Files drawer, as an editor's sidebar.
        e.preventDefault()
        setTab((t) => (t === "media" ? "canvas" : "media"))
      } else if (mod && key === "d" && selDesign && designElement && designEditor.current) {
        e.preventDefault()
        designEditor.current.duplicate(designElement)
      } else if (mod && key === "c" && selDesign && designElement && designEditor.current) {
        e.preventDefault()
        clipboard.current = designEditor.current.outerHtml(designElement)
      } else if (mod && key === "v" && selDesign && clipboard.current && designEditor.current) {
        e.preventDefault()
        designEditor.current.paste(clipboard.current)
      } else if (mod && key === "d" && (selDesign || sel?.cut)) {
        e.preventDefault()
        void duplicate((selDesign ?? sel!.cut!).id)
      } else if (selDesign && designElement && designEditor.current && ["Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
        // The selected element of a design, when the keys come from outside it
        // (after picking it in the layers list).
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
        if (moves[e.key]) designEditor.current.nudge(designElement, ...moves[e.key]!)
        else designEditor.current.remove(designElement)
      } else if ((e.key === "Backspace" || e.key === "Delete") && selDesign) {
        e.preventDefault()
        void removeDesign(selDesign)
      } else if ((e.key === "Backspace" || e.key === "Delete") && sel?.cut && sel.id !== sel.video.path && !selection) {
        // A version (not the board the recording opened as) can be removed.
        e.preventDefault()
        void removeVersion(sel.cut)
      } else if (e.key === "Escape") {
        // A step back at a time: what's picked in a board, the tool, then the board.
        if (selection || designElement || tool !== "select") {
          setSelection(null)
          setDesignElement(null)
          setTool("select")
        } else if (inside) {
          setInside(false)
        } else {
          setSelected(null)
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [toggle, history, editWords, removeDesign, removeVersion, duplicate, selection, sel, selDesign, designElement, tool, inside])

  const registerPlayer = useCallback((id: string, p: CutPlayer | null) => {
    if (p) players.current.set(id, p)
    else players.current.delete(id)
  }, [])

  // A file the player can't open (ProRes, say) plays once its working copy is ready.
  const playbackError = useCallback(
    (id: string) => setBoards((bs) => bs.map((b) => (b.id === id && !b.index ? { ...b, error: "can't play this format; the working copy will" } : b))),
    [],
  )

  const onOpen = bridge ? () => void open() : undefined
  // What's selected, as the AI's suggestions see it.
  const pickedEl = selDesign && inside && designElement ? byPath(parseBody(selDesign.html), designElement) : null
  const selectionKind: SelectionKind = pickedEl ? kindOf(pickedEl) : selDesign ? "design" : sel?.cut ? (selection ? "words" : "video") : "none"

  let exportState: ExportState = { why: "select a board to export it" }
  if (selDesign) {
    const presets = (Object.keys(DESIGN_EXPORTS) as DesignExport[]).map((id) => ({ id, label: DESIGN_EXPORTS[id].label, detail: `${selDesign.width * DESIGN_EXPORTS[id].ratio}×${selDesign.height * DESIGN_EXPORTS[id].ratio}` }))
    exportState = designExport?.id === selDesign.id ? { progress: designExport.at } : working?.boardId === selDesign.id ? { why: "the AI is working" } : { ready: true, presets }
  }
  else if (sel && !sel.cut) exportState = { why: sel.importError || sel.error ? "this recording didn't import" : "still importing" }
  else if (sel?.cut && sel.cut.clips.length === 0) exportState = { why: "every part is cut" }
  else if (sel?.cut && sel.exporting !== undefined) exportState = { progress: sel.exporting }
  else if (sel?.cut && working?.boardId === sel.cut.id) exportState = { why: "the AI is working" }
  else if (sel?.cut) {
    const cut = sel.cut
    // The presets that make a different file: full size always, the rest
    // only when they'd be smaller.
    const presets = (Object.keys(EXPORT_PRESETS) as ExportPreset[])
      .map((id) => ({ id, label: EXPORT_PRESETS[id].label, size: encodeFor(cut.output, id) }))
      .filter((p, i, all) => p.id === "full" || p.id === "small" || p.size.width < all[0]!.size.width)
      .map((p) => ({ id: p.id, label: p.label, detail: `${p.size.width}×${p.size.height}` }))
    exportState = { ready: true, presets }
  }
  const dock = sel ? (
          <Dock
            board={sel}
            clock={clock}
            selection={selection}
            undoKey={bridge?.platform === "darwin" ? "⌘Z" : "ctrl+Z"}
            onSelect={setSelection}
            onEdit={(kind) => void editWords(kind)}
            indexes={Object.fromEntries(recordings.flatMap((r) => (r.sourceId && r.index ? [[r.sourceId, r.index]] : [])))}
            names={Object.fromEntries(recordings.flatMap((r) => (r.sourceId ? [[r.sourceId, stem(r.video.name)]] : [])))}
            onLayer={(op) => void editLayer(op)}
            images={files.filter((f) => f.kind === "image" && f.url).map((f) => ({ path: f.path, url: f.url! }))}
            onFraming={(mode) => void setFraming(mode)}
            onRemoveZoom={(id) => void removeZoom(id)}
            onRemoveEffect={(id) => void removeEffect(id)}
            onTool={(name, args) => void boardTool(name, args)}
            onSeek={seek}
            onSeekSource={seekSource}
            range={range}
            onRange={setRange}
            media={timelineMedia}
            onAdd={addToVideo}
            onTransform={(t) => void transform(t)}
            onPoint={(point, at) => sel?.cut && !working && setPointing({ boardId: sel.cut.id, point, at, busy: false })}
            pointMode={tool === "point"}
          />
  ) : null
  // New video: a new project (in a channel), open on its canvas.
  const newVideo = (channel?: string) => {
    void bridge?.newVideo(channel).catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't make the project.", detail: cleanError(e), problem: true }))
  }
  // A project from the sidebar, Home or a channel: open on its canvas.
  const openProjectAt = (dir: string) => {
    if (dir === project?.dir) {
      setTab("canvas")
      return setScreen({ kind: "project" })
    }
    void bridge?.openRecent(dir).catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't open that project.", detail: cleanError(e), problem: true }))
  }
  const showProject = (dir: string) => void bridge?.showProject(dir).catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't show that folder.", detail: cleanError(e), problem: true }))
  const forget = (dir: string) => void bridge?.forgetRecent(dir).then(setRecent, (e: unknown) => note({ who: "eyeoh", text: "Couldn't take it off the list.", detail: cleanError(e), problem: true }))
  const moveProject = (dir: string, channel: string) =>
    void bridge
      ?.moveProject(dir, channel)
      .then((list) => {
        setChannels(list)
        setRecent((rs) => rs.map((p) => (p.dir === dir ? { ...p, channel } : p)))
      })
      .catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't move that project.", detail: cleanError(e), problem: true }))
  // The open project's channel, and the recent list with its pieces as they are now.
  const recentNow = useMemo(() => {
    if (!project?.dir) return recent
    const counts: Record<PieceStatus, number> = { planned: 0, making: 0, review: 0, done: 0 }
    for (const x of pieces) counts[x.status]++
    const reviewing = pieces.filter((x) => x.status === "review").map((x) => ({ number: x.number, title: x.title, kind: x.kind }))
    const doneAt = pieces.filter((x) => x.status === "done").map((x) => x.updatedAt)
    return recent.map((p) => (p.dir === project.dir ? { ...p, pieces: counts, reviewing, doneAt } : p))
  }, [recent, pieces, project?.dir])
  const projectChannel = channels.find((c) => c.id === recentNow.find((p) => p.dir === project?.dir)?.channel) ?? channels[0]
  const channelNow = screen.kind === "channel" ? channels.find((c) => c.id === screen.id) : undefined
  const closeProject = () => void bridge?.closeProject().catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't close the project.", detail: cleanError(e), problem: true }))
  const mediaProps: MediaProps | null = project?.dir
    ? {
        files,
        recordings,
        dir: project.dir,
        video: sel?.cut ? sel.cut.name : null,
        onUse: (asset) => {
          setTab("canvas")
          void useAsset(asset)
        },
        onMusic: (file) => void changeSound({ music: { file, volume: 25, duck: true } }),
        onAdd: () =>
          void bridge
            ?.addFiles()
            .then((added) => {
              if (added.length > 0) note({ who: "you", text: added.length === 1 ? `Added ${added[0]}.` : `Added ${added.length} files.`, detail: "jove reads recordings on its own" })
              return refreshFiles()
            })
            .catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't add those.", detail: cleanError(e), problem: true })),
        onShowFolder: () => void bridge?.openAssets().catch(() => {}),
      }
    : null
  const movable = sel?.cut ? { id: sel.cut.id, name: sel.cut.name } : selDesign ? { id: selDesign.id, name: selDesign.name } : null
  return (
    <SidebarProvider data-shell className="h-full min-h-0">
      <AppSidebar
        screen={screen}
        channels={channels}
        recent={recentNow}
        current={project?.dir ?? null}
        onHome={() => setScreen({ kind: "home" })}
        onChannel={(id) => setScreen({ kind: "channel", id })}
        onOpen={openProjectAt}
        onNewVideo={(c) => newVideo(c)}
        onNewChannel={() => setNewChannelOpen(true)}
        onSettings={() => setScreen({ kind: "settings" })}
        ai={ai ? { ready: ai.ready, label: ai.ready ? ai.model.replace(/^anthropic\//, "") : (ai.why ?? "not set up"), making: pieces.find((x) => x.id === making)?.number ?? null } : null}
        onAi={() => {
          if (!ai?.ready) setScreen({ kind: "settings" })
          else if (making && project?.dir) setScreen({ kind: "project" })
        }}
        user={user}
        theme={theme}
        onTheme={(t) => {
          applyTheme(t)
          setTheme(t)
        }}
        onShowProject={showProject}
        onMoveProject={moveProject}
        onForget={forget}
        onDelete={bridge ? setDeleting : undefined}
      />
      <SidebarInset className="relative min-w-0 overflow-hidden md:h-[calc(100svh-1rem)] md:border md:border-sidebar-border">
        {screen.kind === "settings" && bridge && (
          <div data-settings-screen className="flex min-h-0 flex-1 flex-col">
            <PageHeader>
              <Crumb>Settings</Crumb>
            </PageHeader>
            <div className="min-h-0 flex-1">
          <SettingsPage
            load={() => bridge.settings()}
            onModel={async (id) => {
              const st = await bridge.setModel(id)
              void bridge.aiStatus().then(setAi, () => {})
              return st
            }}
            onEngine={async (engine) => {
              const st = await bridge.setEngine(engine)
              void bridge.aiStatus().then(setAi, () => {})
              return st
            }}
            onClaudeModel={async (m) => {
              const st = await bridge.setClaudeModel(m)
              void bridge.aiStatus().then(setAi, () => {})
              return st
            }}
            onKey={async (key) => {
              try {
                setAi(await bridge.setApiKey(key))
                return null
              } catch (e) {
                return cleanError(e)
              }
            }}
            onProjectsDir={async () => {
              const st = await bridge.chooseProjectsDir()
              void loadProject()
              return st
            }}
            onShowProjectsDir={() => void bridge.showProjectsHome().catch(() => {})}
            onEditServices={() => void bridge.editServices().catch(() => {})}
            theme={theme}
            onTheme={(t) => {
              applyTheme(t)
              setTheme(t)
            }}
          />
            </div>
          </div>
        )}
        {screen.kind === "channel" && channelNow && (
          <ChannelPage
            channel={channelNow}
            channels={channels}
            projects={recentNow.filter((p) => (p.channel ?? channels[0]?.id) === channelNow.id)}
            onNewVideo={() => newVideo(channelNow.id)}
            onOpen={openProjectAt}
            onRename={async (name) => {
              if (bridge) setChannels(await bridge.renameChannel(channelNow.id, name))
            }}
            onShowProject={showProject}
            onMoveProject={moveProject}
            onForget={forget}
            onDelete={setDeleting}
            onDrop={(paths) => void startNew(paths, "", channelNow.id)}
          />
        )}
        {(screen.kind === "home" || (screen.kind === "project" && !project?.dir) || (screen.kind === "channel" && !channelNow)) && (
          <HomePage
            user={user}
            channels={channels}
            recent={recentNow}
            aiReady={!!ai?.ready}
            onNewVideo={() => newVideo(channels[0]?.id)}
            onOpen={openProjectAt}
            onChannel={(id) => setScreen({ kind: "channel", id })}
            onSettings={() => setScreen({ kind: "settings" })}
            onDrop={(paths) => void startNew(paths, "", channels[0]?.id)}
          />
        )}
        {project?.dir && (
          <div data-page className={screen.kind === "project" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
            <PageHeader
              actions={
                <>
                  {ai && (
                    <button type="button" data-ai-pill onClick={() => !ai.ready && setScreen({ kind: "settings" })} className="hidden h-7 items-center gap-1.5 rounded-md border px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground sm:inline-flex">
                      <span className={cn("size-1.5 rounded-full", !ai.ready ? "bg-muted-foreground/50" : working ? "animate-pulse bg-running" : "bg-review")} />
                      {!ai.ready ? "Set up the AI" : working ? "jove is working" : ai.model.replace(/^anthropic\//, "")}
                    </button>
                  )}
                  {!askOpen && (tab === "canvas" || tab === "media") && (
                    <Button variant="outline" size="sm" className="h-7" data-ask-pill onClick={() => setAskOpen(true)} title="Ask jove (⌘K)">
                      <Sparkles /> Ask jove
                    </Button>
                  )}
                  {tab === "canvas" && (sel || selDesign) && <ExportButton state={exportState} onExport={(preset) => void exportBoard(preset)} />}
                  {/* New piece, with the other ways in under its arrow: a brief
                      jove plans into pieces, and every planned one made. */}
                  <div className="flex">
                    <Button size="sm" variant={tab === "canvas" && (sel || selDesign) ? "outline" : "default"} className="h-7 rounded-r-none" data-new-piece-button onClick={() => setNewPiece({ open: true, mode: "one" })}>
                      <Plus /> New piece <Kbd>N</Kbd>
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="sm" variant={tab === "canvas" && (sel || selDesign) ? "outline" : "default"} className="h-7 rounded-l-none border-l border-l-background/25 px-1.5" data-new-piece-menu aria-label="More ways to add pieces">
                          <ChevronDown />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-52">
                        <DropdownMenuItem data-plan-pieces onSelect={() => setNewPiece({ open: true, mode: "plan" })}>
                          <Sparkles /> Plan from a brief…
                        </DropdownMenuItem>
                        <DropdownMenuItem data-make-all disabled={plannedCount === 0 || !!canvasPieces.cantMake} onSelect={() => void makeAll()}>
                          <Sparkles /> {plannedCount > 0 ? `Make all ${plannedCount} planned` : "Make all planned"}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </>
              }
            >
              <Crumb data-crumb-projects onClick={() => setScreen({ kind: "channel", id: projectChannel?.id ?? channels[0]?.id ?? "ch1" })}>
                {projectChannel && <ChannelMark name={projectChannel.name} className="size-4 rounded-[4px] text-[9px]" />}
                {projectChannel?.name ?? "Projects"}
              </Crumb>
              <span data-crumb-project className="truncate font-medium">
                {project.name}
              </span>
              {tab === "canvas" && pages.length > 0 && (
                <>
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  <div className="no-drag">
                    <PagePicker pages={pages} page={currentPage} selected={movable} onPage={showPage} onNew={() => void pageAction("new")} onRename={(id, name) => void pageAction("rename", id, name)} onRemove={(id) => void pageAction("remove", id)} onMove={(boardId, pageId) => void pageAction("move", boardId, pageId)} />
                  </div>
                </>
              )}
            </PageHeader>
            <TabBar tabs={PROJECT_TABS} value={tab} onChange={setTab}>
              <div ref={setToolSlot} className={`flex min-w-0 items-center ${tab === "canvas" ? "" : "hidden"}`} />
            </TabBar>
            <div className="flex min-h-0 flex-1">
              <main className="flex min-h-0 min-w-0 flex-1 flex-col">
                {tab === "insights" && <InsightsTab pieces={pieces} about={recentNow.find((p) => p.dir === project.dir)} />}
                {tab === "settings" && (
                  <SettingsTab
                    about={recentNow.find((p) => p.dir === project.dir)}
                    channels={channels}
                    onShow={() => showProject(project.dir!)}
                    onMove={(c) => moveProject(project.dir!, c)}
                    onForget={() => forget(project.dir!)}
                    onDelete={() => {
                      const me = recentNow.find((p) => p.dir === project.dir)
                      if (me) setDeleting(me)
                    }}
                  />
                )}
                {tab === "media" && mediaProps && <MediaPanel {...mediaProps} page />}
                <div className={`relative flex min-h-0 flex-1 flex-col ${tab === "canvas" ? "" : "hidden"}`}>
          <CanvasView
            chromeInset={mac}
            toolbarSlot={toolSlot}
            pieces={canvasPieces}
            exportButton={null}
            onHome={bridge ? () => void bridge.closeProject().catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't close the project.", detail: cleanError(e), problem: true })) : undefined}
            projectsPage={
              bridge
                ? {
                    home,
                    onStart: (paths, brief) => void startNew(paths, brief),
                    onNewVideo: newVideo,
                    onChoose: () => bridge.chooseRecordings().catch(() => []),
                    onShowHome: () => void bridge.showProjectsHome().catch(() => {}),
                    onShowProject: (dir) => void bridge.showProject(dir).catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't show that folder.", detail: cleanError(e), problem: true })),
                    onForget: (dir) => void bridge.forgetRecent(dir).then(setRecent, (e: unknown) => note({ who: "eyeoh", text: "Couldn't take it off the list.", detail: cleanError(e), problem: true })),
                    onDelete: setDeleting,
                    onDropFolder: (dir) => void bridge.openDroppedFolder(dir).catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't open that as a project.", detail: cleanError(e), problem: true })),
                  }
                : undefined
            }
            onBoard={(id) => {
              if (id !== selected) select(id)
              setDesignElement(null)
              setInside(false)
            }}
            layers={{
              open: layersOpen,
              onToggle: () => setLayersOpen((o) => !o),
              panel: selDesign ? (
                <LayersPanel
                  design={selDesign}
                  selected={designElement}
                  onClose={() => setLayersOpen(false)}
                  onSelect={(path) => {
                    setInside(true)
                    setDesignElement(path)
                  }}
                />
              ) : sel?.cut ? (
                <VideoLayersPanel
                  cut={sel.cut}
                  names={Object.fromEntries(recordings.flatMap((r) => (r.sourceId ? [[r.sourceId, stem(r.video.name)]] : [])))}
                  atMs={clock.ms}
                  onSeek={seek}
                  onClose={() => setLayersOpen(false)}
                  onRemove={(ref) => void (ref.kind === "layer" ? editLayer({ op: "remove", layerId: ref.id }) : boardTool(ref.kind === "overlay" ? "remove_overlay" : "remove_sound", { id: ref.id }))}
                />
              ) : null,
            }}
            theme={theme}
            onTheme={(t) => {
              applyTheme(t)
              setTheme(t)
            }}
            playback={sel?.cut ? { clock, onToggle: toggle, onSeek: seek, onSeekSource: seekSource, onCaptions: (on) => void setCaptions(on), onSound: (change) => void changeSound(change), audioFiles: files.filter((f) => f.kind === "audio").map((f) => f.path) } : null}
            home={null}
            boards={boards.filter((b) => !b.cut || !currentPage || pageOf(pages, b.cut) === currentPage)}
            designs={designs.filter((d) => !currentPage || pageOf(pages, d) === currentPage)}
            pages={pages}
            page={currentPage}
            onPage={showPage}
            onPageAction={(what, a, b) => void pageAction(what, a, b)}
            designExport={designExport}
            selected={selected}
            inside={inside}
            onSelect={select}
            onEnter={(id) => {
              if (id !== selected) select(id)
              setInside(true)
            }}
            onDeselect={() => {
              setSelected(null)
              setDesignElement(null)
              setSelection(null)
              setInside(false)
            }}
            onMoveBoard={async (id, x, y) => {
              if (!bridge) return
              try {
                applied(await bridge.placeBoards([{ id, x, y }]))
              } catch (e) {
                note({ who: "eyeoh", text: "Couldn't move that.", detail: cleanError(e), problem: true })
              }
            }}
            onOpen={onOpen}
            project={!!project}
            recent={recent}
            onNewProject={bridge ? () => void bridge.newProject().catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't make the project.", detail: cleanError(e), problem: true })) : undefined}
            onOpenRecent={bridge ? (dir) => void bridge.openRecent(dir).catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't open that project.", detail: cleanError(e), problem: true })) : undefined}
            onNewDesign={bridge ? (size) => void newDesign(size) : undefined}
            onNewVersion={bridge && sel?.cut ? (aspect) => void newVersion(aspect) : undefined}
            tool={tool}
            onTool={setTool}
            onReframe={(id, x, y) => void reframe(id, x, y)}
            onZoomAt={(id, x, y) => void zoomAt(id, x, y)}
            designElement={designElement}
            onDesignElement={setDesignElement}
            onDesignChange={(id, change, label) => void saveDesign(id, change, label)}
            onDesignEditor={(ed) => {
              designEditor.current = ed
              setEditor(ed)
            }}
            onDropImage={(id, file, at) => void placeImage(id, file, at)}
            onDropFiles={bridge ? (files) => void dropFiles(files) : undefined}
            onDropAsset={(asset, at) => void useAsset(asset, at)}
            brand={brand}
            options={Object.fromEntries(
              optionGroups
                .map((g) => g.filter((id) => designs.some((d) => d.id === id)))
                .filter((g) => g.length >= 2)
                .flatMap((g) => g.map((id, i) => [id, { index: i + 1, total: g.length }] as const)),
            )}
            onKeep={(id) => void keepOption(id)}
            fileUrls={Object.fromEntries(files.filter((f) => f.url).map((f) => [f.path, f.url!]))}
            recordingsBySource={Object.fromEntries(recordings.flatMap((r) => (r.sourceId && r.index ? [[r.sourceId, { proxy: r.index.proxy, words: r.index.words }]] : [])))}
            onPlayer={registerPlayer}
            onPlaybackError={playbackError}
            onPoint={pointAt}
          />
                </div>
        {selDesign && view === "canvas" && <DesignInspector onBoard={() => (setDesignElement(null), setInside(false))} design={selDesign} selected={designElement} editor={editor} onBoardChange={(change, label) => void saveDesign(selDesign.id, change, label)} images={files.filter((f) => f.kind === "image" && f.url).map((f) => ({ path: f.path, url: f.url! }))} />}
        {sel && view === "canvas" && dock}
        {!sel && !selDesign && project?.dir && view === "canvas" && (
          <section aria-label="Timeline" className="relative z-[1] flex h-[330px] flex-none flex-col gap-2 bg-panel px-4 pt-2.5 pb-2 elev-deck">
            <div className="flex h-6 flex-none items-center text-[11px] text-fg3">No video picked</div>
            <EmptyTimeline onDropAsset={(a) => void useAsset(a)} />
          </section>
        )}
              </main>
              {askOpen && (tab === "canvas" || tab === "media") && (
                <aside data-ask-panel className="relative z-[2] flex w-[360px] flex-none flex-col border-l border-line bg-[linear-gradient(180deg,var(--color-panel)_40%,color-mix(in_srgb,var(--color-sulfur)_6%,var(--color-panel)))]">
          <AskBar
            docked
            onClose={() => setAskOpen(false)}
            openKey={openKey}
            production={{
              onToggle: (entryId, itemId) => patchProduction(entryId, (pr) => ({ ...pr, items: pr.items.map((i) => (i.id === itemId ? { ...i, chosen: !i.chosen } : i)) })),
              onApprove: (entryId, itemId) => patchProduction(entryId, (pr) => ({ ...pr, items: pr.items.map((i) => (i.id === itemId ? { ...i, approved: !i.approved } : i)) })),
              onMake: (entryId) => void makeProduction(entryId),
              onShow: showDeliverable,
            }}
            chats={chats}
            chat={chat}
            onChat={setChat}
            onNewChat={newChat}
            onRemoveChat={removeChat}
            run={working ? run : null}
            onAnswer={(id, answer) => {
              say({ who: "you", text: answer })
              void bridge?.answerAgent(id, answer)
            }}
            project={project?.dir ? { name: project.name, path: project.displayDir, dir: project.dir } : null}
            recent={recent}
            onOpenRecent={bridge ? (dir) => void bridge.openRecent(dir).catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't open that project.", detail: cleanError(e), problem: true })) : undefined}
            onAllProjects={bridge ? () => void bridge.closeProject().catch((e: unknown) => note({ who: "eyeoh", text: "Couldn't close the project.", detail: cleanError(e), problem: true })) : undefined}
            onRewind={(task, step, label) => void rewind(task, step, label)}
            files={files.map((f) => f.path)}
            recipes={recipes}
            needsKey={!!ai && !ai.ready && ai.engine !== "claude-code"}
            onSetKey={
              bridge
                ? async (key) => {
                    try {
                      setAi(await bridge.setApiKey(key))
                      note({ who: "eyeoh", text: "The AI is ready.", detail: "your OpenRouter key is kept, encrypted, on this Mac" })
                      return null
                    } catch (e) {
                      return cleanError(e)
                    }
                  }
                : undefined
            }
            canAsk={!!ai?.ready && !working}
            placeholder={projectEmpty ? "What are we making?" : placeholderFor(selectionKind)}
            status={!ai ? "" : !ai.ready ? (ai.why ?? "the AI isn't set up") : ai.engine === "claude-code" ? `${ai.model} (your login)` : `${ai.model.replace(/^anthropic\//, "")} · OpenRouter`}
            working={working?.step ?? null}
            onAsk={(r) => void ask(r)}
            onStop={stop}
          />
                </aside>
              )}
            </div>
          </div>
        )}
          <Toasts toasts={toasts} right={16} onDismiss={(id) => setToasts((ts) => ts.filter((t) => t.id !== id))} onShowFile={bridge ? (f) => void bridge.showFile(f).catch(() => {}) : undefined} />
      </SidebarInset>
      <PieceSheet
        piece={pieces.find((x) => x.id === pieceOpen) ?? null}
        project={project?.name ?? ""}
        canMake={!!ai?.ready && !working}
        making={!!making && making === pieceOpen}
        onClose={() => setPieceOpen(null)}
        onMake={(x) => void makePiece(x)}
        onStatus={(x, st) => void updatePiece(x.id, { status: st })}
        onBrief={(x, brief) => void updatePiece(x.id, { brief })}
        onChanges={(x) => {
          setPieceOpen(null)
          pieceOnCanvas(x)
          setAskOpen(true)
          setOpenKey((n) => n + 1)
        }}
        onRemove={(x) => {
          setPieceOpen(null)
          void bridge?.removePiece(x.id).then(setPieces, (e: unknown) => note({ who: "eyeoh", text: "Couldn't remove that piece.", detail: cleanError(e), problem: true }))
        }}
      />
      <NewPieceDialog
        open={newPiece.open}
        mode={newPiece.mode}
        onOpenChange={(open) => setNewPiece((n) => ({ ...n, open }))}
        project={project?.name ?? "this project"}
        canPlan={!!ai?.ready && !working}
        onAdd={async (x) => {
          if (!bridge) return
          setPieces(await bridge.addPieces([{ title: x.title, kind: x.kind, brief: x.brief }], "hand"))
          setTab("canvas")
        }}
        onPlan={(brief) => planPieces(brief, false)}
      />
      <NewChannelDialog
        open={newChannelOpen}
        onOpenChange={setNewChannelOpen}
        onCreate={async (name) => {
          if (!bridge) return
          const list = await bridge.newChannel(name)
          setChannels(list)
          const made = list[list.length - 1]
          if (made) setScreen({ kind: "channel", id: made.id })
        }}
      />
      {pointing && (
        <PointAsk key={`${pointing.at.x},${pointing.at.y}`} at={pointing.at} label={pointing.point.label} busy={pointing.busy} onSend={(text) => void askPointed(text)} onClose={() => setPointing((p) => (p?.busy ? p : null))} />
      )}
      {deleting && bridge && (
        <DeleteProject
          project={deleting}
          onCancel={() => setDeleting(null)}
          onDelete={async () => {
            try {
              setRecent(await bridge.deleteProject(deleting.dir))
              setDeleting(null)
            } catch (e) {
              setDeleting(null)
              note({ who: "eyeoh", text: "Couldn't delete that project.", detail: cleanError(e), problem: true })
            }
          }}
        />
      )}
    </SidebarProvider>
  )
}

const NEW_CHAT = "New chat"

function freshChat(): ChatSession {
  return { id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: NEW_CHAT, log: [], updatedAt: Date.now() }
}

// A project's tabs, in jove's tab strip: the Canvas (its pieces, where
// they're made and changed), Media, and jove's Insights and Settings.
type ProjectTab = "canvas" | "media" | "insights" | "settings"
const PROJECT_TABS: Array<{ value: ProjectTab; label: string; attrs?: Record<string, string> }> = [
  { value: "canvas", label: "Canvas" },
  { value: "media", label: "Media", attrs: { "data-media-button": "" } },
  { value: "insights", label: "Insights" },
  { value: "settings", label: "Settings" },
]

// What a planned deliverable is, as a piece.
const KIND_OF: Record<DeliverableKind, PieceKind> = { main: "video", short: "short", thumbnail: "thumbnail", design: "design", other: "design" }

// pieceRequest: what the AI is asked to make a piece: what it is, its
// brief, the plan it made for it; as one new board, and nothing else.
function pieceRequest(x: Piece): string {
  const what: Record<PieceKind, string> = { video: "a video: a cut of the recordings", short: "a vertical 9:16 Short from the recordings", thumbnail: "a 1280×720 thumbnail design", design: "a design" }
  return `Make this piece of the project: "${x.title}", ${what[x.kind]}.${x.brief ? ` The brief: ${x.brief}` : ""}${x.request ? ` Your plan for it: ${x.request}` : ""}\nMake it as one new board, named for the piece, and change nothing else.`
}

// useFullScreen says whether the window fills the screen (macOS hides the
// traffic lights then).
function useFullScreen(): boolean {
  const check = () => window.innerWidth >= screen.width && window.innerHeight >= screen.height
  const [full, setFull] = useState(check)
  useEffect(() => {
    const onResize = () => setFull(check())
    window.addEventListener("resize", onResize)
    return () => window.removeEventListener("resize", onResize)
  }, [])
  return full
}

// chatFrom is a chat the project kept, if it still reads as one.
function chatFrom(c: SavedChat): ChatSession[] {
  if (!c || typeof c.id !== "string" || typeof c.title !== "string" || !Array.isArray(c.log)) return []
  const log = c.log.filter((l): l is LogEntry => {
    const e = l as Partial<LogEntry> | null
    return !!e && typeof e.id === "number" && (e.who === "you" || e.who === "eyeoh") && typeof e.text === "string"
  })
  return log.length > 0 ? [{ id: c.id, title: c.title, log, updatedAt: typeof c.updatedAt === "number" ? c.updatedAt : 0 }] : []
}

// titleFrom names a chat after the first thing you did in it.
function titleFrom(text: string): string {
  const t = text.replace(/\s+/g, " ").trim().replace(/\.$/, "")
  return t.length > 40 ? `${t.slice(0, 40)}…` : t || NEW_CHAT
}

// videoIn is the video board an edit result changed, if any.
function videoIn(r: EditResult): VideoBoard | undefined {
  return r.boards.find((b): b is VideoBoard => b.kind === "video")
}

// changes says what a request changed, in short: "−00:12.4 · +cc captions ·
// +1 layer · +thumbnail · $0.04".
// isVideo: a video file, by its extension, imported as a recording.
function isVideo(file: string): boolean {
  return /\.(mov|mp4|m4v|webm|mkv)$/i.test(file)
}

function changes(target: ProjectBoard | null, r: EditResult, designsBefore: DesignBoard[], costUsd: number | null): string {
  const parts: string[] = []
  const after = videoIn(r)
  if (target?.kind === "video" && after) {
    const delta = boardDurationMs(after) - boardDurationMs(target)
    if (Math.abs(delta) >= 50) parts.push(formatDelta(delta))
    if (after.captions.enabled !== target.captions.enabled) parts.push(after.captions.enabled ? "+cc captions" : "−cc captions")
    if (after.audio.denoise !== target.audio.denoise) parts.push(after.audio.denoise ? "+denoise" : "−denoise")
    if (after.audio.loudnessLufs !== target.audio.loudnessLufs) parts.push(after.audio.loudnessLufs === null ? "loudness as recorded" : `${after.audio.loudnessLufs} LUFS`.replace("-", "−"))
    const layers = after.layers.length - target.layers.length
    if (layers !== 0) parts.push(`${layers > 0 ? "+" : "−"}${Math.abs(layers)} ${Math.abs(layers) === 1 ? "layer" : "layers"}`)
    else if (JSON.stringify(after.layers) !== JSON.stringify(target.layers)) parts.push("layers changed")
  }
  for (const d of r.boards.filter((b): b is DesignBoard => b.kind === "design")) parts.push(designsBefore.some((x) => x.id === d.id) ? `changed ${d.name}` : `+${d.name}`)
  if (parts.length === 0) parts.push("no change")
  if (costUsd !== null) parts.push(costUsd < 0.01 ? "<$0.01" : `$${costUsd.toFixed(2)}`)
  return parts.join(" · ")
}

// summary is an import's result in a line: "4 shots · 212 words · −16 LUFS".
function summary(index: VideoIndex): string {
  const parts = [`${index.shots.length} ${index.shots.length === 1 ? "shot" : "shots"}`]
  if (index.transcript === "done") parts.push(`${index.words.length} ${index.words.length === 1 ? "word" : "words"}`)
  if (index.transcript === "no-audio") parts.push("no audio")
  if (index.loudnessLufs !== null) parts.push(`${index.loudnessLufs.toFixed(0).replace("-", "−")} LUFS`)
  return parts.join(" · ")
}

// cleanError drops Electron's "Error invoking remote method …" wrapper.
function cleanError(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e)
  return message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "")
}

// projectNameFor names a new project for its brief (its first words), or
// its first recording.
function projectNameFor(brief: string, paths: string[]): string {
  const words = brief
    .split(/[.!?\n]/)[0]!
    .replace(/[^\p{L}\p{N}' -]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .join(" ")
  if (words) return words.charAt(0).toUpperCase() + words.slice(1)
  const first = paths[0]?.split("/").pop() ?? ""
  return first.replace(/\.[^.]+$/, "") || "Untitled"
}
