// The stage's player: plays a board's cut from the working copy. Two video
// elements take turns: while one plays a clip, the other waits, paused, at
// the start of the next one, so a cut is a switch rather than a seek.
// At a cut with a transition (src/shared/transitions.ts) the two play
// together for a moment: the waiting one starts before its clip's start,
// the other plays on past its clip's end, and they're drawn blended, as
// export's xfade draws them.
import { atBoardTime, atSourceTime, clipStarts } from "../shared/edit"
import type { Clip } from "../shared/project"
import { blendAt, blends, blendStyles, type Blend } from "../shared/transitions"

// Switch to the next clip this close to the end of the current one: about a
// frame, so the part that was cut never shows.
const LOOKAHEAD_MS = 25

// HTMLMediaElement.HAVE_METADATA (spelled out so tests run in Node): the
// element knows the file's length and can seek.
const HAVE_METADATA = 1

export interface PlayerState {
  boardMs: number // where the cut is
  sourceMs: number // where the recording is
  playing: boolean
  durationMs: number // of the cut
}

export class CutPlayer {
  private readonly els: [HTMLVideoElement, HTMLVideoElement]
  private readonly stop = new AbortController()
  private active: 0 | 1 = 0
  private clips: Clip[] | null = null // null: play the video straight through
  private clip = 0 // the clip that's playing
  private playing = false
  private lastMs = 0 // the recording's position, kept while a file (re)loads
  private frame = 0
  // A cut can play several recordings: their files by source id, and which
  // one each element has loaded (null: what its src attribute says).
  private srcs: Record<string, string> = {}
  private loadedSource: [string | null, string | null] = [null, null]
  // The cut's transitions, and whether one is being drawn (and, after its
  // cut, readying the next clip waits until it's over).
  private blendList: Blend[] = []
  private blending = false
  private prepareAfterBlend = false

  constructor(a: HTMLVideoElement, b: HTMLVideoElement) {
    this.els = [a, b]
    const signal = this.stop.signal
    this.els.forEach((el, i) => {
      el.addEventListener("loadedmetadata", () => this.loaded(i), { signal })
      el.addEventListener("ended", () => i === this.active && this.next(), { signal })
    })
    this.show()
  }

  dispose() {
    this.stop.abort()
    cancelAnimationFrame(this.frame)
    for (const el of this.els) el.pause()
  }

  // setSources says where each recording a cut plays is.
  setSources(srcs: Record<string, string>) {
    this.srcs = srcs
    const c = this.clips?.[this.clip]
    if (c) {
      this.use(this.active, c.source)
      this.prepare()
    }
  }

  // use makes element i play the given recording, loading it if it hasn't
  // (and, loaded, it goes to where it should be).
  private use(i: number, source: string) {
    const url = this.srcs[source]
    const el = this.els[i]!
    if (!url) return
    if (this.loadedSource[i] === source && el.currentSrc) return
    if (this.loadedSource[i] === null && el.currentSrc === url) {
      this.loadedSource[i] = source
      return
    }
    this.loadedSource[i] = source
    if (el.currentSrc !== url) el.src = url
  }

  // setClips changes the cut. The player stays on the same moment of the
  // recording if it still plays, or moves on to the next moment that does.
  setClips(clips: Clip[] | null) {
    this.clips = clips
    this.blendList = clips ? blends(clips) : []
    if (!clips || clips.length === 0) {
      this.clip = 0
      if (clips) this.pause()
      return
    }
    const at = this.position()
    const i = clips.findIndex((c) => at >= c.inMs && at < c.outMs)
    if (i >= 0) {
      this.clip = i
      this.prepare()
      this.blend()
    } else {
      this.seekSource(at)
    }
  }

  state(): PlayerState {
    const el = this.els[this.active]
    const sourceMs = this.position()
    const playing = this.playing && !el.paused
    if (!this.clips) {
      const d = el.duration
      return { boardMs: sourceMs, sourceMs, playing, durationMs: Number.isFinite(d) ? Math.round(d * 1000) : 0 }
    }
    const starts = clipStarts(this.clips)
    const total = starts[starts.length - 1]!
    const c = this.clips[this.clip]
    if (!c) return { boardMs: total, sourceMs, playing: false, durationMs: total }
    const boardMs = starts[this.clip]! + Math.min(Math.max(sourceMs - c.inMs, 0), c.outMs - c.inMs)
    return { boardMs, sourceMs, playing, durationMs: total }
  }

  play() {
    if (this.clips?.length === 0) return
    const s = this.state()
    if (s.durationMs > 0 && s.boardMs >= s.durationMs - LOOKAHEAD_MS) this.seek(0)
    this.playing = true
    void this.els[this.active].play().catch(() => {})
    this.watch()
  }

  pause() {
    this.playing = false
    cancelAnimationFrame(this.frame)
    for (const el of this.els) el.pause()
  }

  // seek goes to a moment of the cut.
  seek(boardMs: number) {
    if (!this.clips) return this.goTo(0, boardMs)
    if (this.clips.length === 0) return
    const p = atBoardTime(this.clips, boardMs)
    this.goTo(p.clip, p.sourceMs)
  }

  // seekSource goes to a moment of the recording, or the next one that plays.
  seekSource(sourceMs: number) {
    if (!this.clips) return this.goTo(0, sourceMs)
    if (this.clips.length === 0) return
    const p = atSourceTime(this.clips, this.clips[0]!.source, sourceMs)
    this.goTo(p.clip, p.sourceMs)
  }

  // position is where the recording is, in ms. While a file loads it's
  // where it was before.
  private position(): number {
    const el = this.els[this.active]
    if (el.readyState >= HAVE_METADATA) this.lastMs = Math.round(el.currentTime * 1000)
    return this.lastMs
  }

  private goTo(clip: number, sourceMs: number) {
    this.clip = clip
    this.lastMs = sourceMs
    const c = this.clips?.[clip]
    if (c) this.use(this.active, c.source)
    setTime(this.els[this.active], sourceMs)
    this.prepareAfterBlend = false
    this.prepare()
    this.blend()
  }

  // prepare sends the waiting element to the start of the next clip, with
  // that clip's recording loaded.
  private prepare() {
    const next = this.clips?.[this.clip + 1]
    if (!next) return
    this.use(1 - this.active, next.source)
    setTime(this.els[1 - this.active]!, next.inMs)
  }

  private loaded(i: number) {
    if (i !== this.active) {
      const next = this.clips?.[this.clip + 1]
      if (next) setTime(this.els[i]!, next.inMs)
      this.blend()
      return
    }
    setTime(this.els[i]!, this.lastMs)
    if (this.playing) void this.els[i]!.play().catch(() => {})
  }

  // watch checks every frame, while playing, whether a clip is ending.
  private watch() {
    cancelAnimationFrame(this.frame)
    const tick = () => {
      if (!this.playing) return
      const c = this.clips?.[this.clip]
      if (c && this.position() >= c.outMs - LOOKAHEAD_MS) this.next()
      this.blend()
      if (this.playing) this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }

  // next moves on to the next clip, or stops at the end.
  private next() {
    if (!this.clips) {
      this.playing = false
      return
    }
    const cur = this.clips[this.clip]
    const n = this.clips[this.clip + 1]
    if (!cur || !n) {
      this.pause()
      if (cur) this.goTo(this.clip, cur.outMs)
      return
    }
    this.clip++
    if (n.inMs === cur.outMs && n.source === cur.source) return this.prepare() // the next clip carries straight on
    const from = this.els[this.active]
    this.active = this.active === 0 ? 1 : 0
    const to = this.els[this.active]
    if (Math.abs(to.currentTime * 1000 - n.inMs) > LOOKAHEAD_MS) setTime(to, n.inMs)
    void to.play().catch(() => {})
    // Into a transition: the clip going out plays on under it, and the next
    // clip is readied once it's over.
    if (this.blendList.some((b) => b.index === this.clip)) {
      this.prepareAfterBlend = true
      this.show()
      return
    }
    from.pause()
    this.show()
    this.prepare()
  }

  // blend draws the transition at this moment, if one is playing: the
  // other element showing the clip on the other side of the cut, in step,
  // and both styled as xfade draws them. Between transitions it puts the
  // elements back as they were, and readies the next clip if that waited.
  private blend() {
    const clips = this.clips
    const at = clips && this.blendList.length > 0 ? blendAt(this.blendList, this.state().boardMs) : null
    if (!clips || !at) {
      if (this.blending) {
        this.blending = false
        const other = this.els[1 - this.active]!
        other.pause()
        this.show()
      }
      if (this.prepareAfterBlend) {
        this.prepareAfterBlend = false
        this.prepare()
      }
      return
    }
    const { blend: b, t } = at
    const into = this.clip >= b.index // past the cut: the active element plays the incoming clip
    const other = this.els[1 - this.active]!
    const otherClip = clips[into ? b.index - 1 : b.index]!
    const boardMs = this.state().boardMs
    const want = into ? otherClip.outMs + (boardMs - b.cutMs) : otherClip.inMs - (b.cutMs - boardMs)
    this.use(1 - this.active, otherClip.source)
    if (other.readyState >= HAVE_METADATA) {
      const off = Math.abs(other.currentTime * 1000 - want)
      if (this.playing) {
        if (off > 80) other.currentTime = want / 1000
        if (other.paused) void other.play().catch(() => {})
      } else {
        if (off > 15) other.currentTime = want / 1000
        if (!other.paused) other.pause()
      }
    }
    this.blending = true
    const incoming = into ? this.els[this.active] : other
    const outgoing = into ? other : this.els[this.active]
    const st = blendStyles(b.kind, t)
    for (const [el, s, z] of [[outgoing, st.out, "0"], [incoming, st.in, "1"]] as const) {
      el.style.opacity = String(s.opacity)
      el.style.clipPath = s.clipPath
      el.style.transform = s.transform
      el.style.zIndex = z
    }
  }

  private show() {
    this.els.forEach((el, i) => {
      el.style.opacity = i === this.active ? "1" : "0"
      el.style.clipPath = ""
      el.style.transform = ""
      el.style.zIndex = ""
      el.toggleAttribute("data-active", i === this.active)
    })
  }
}

function setTime(el: HTMLVideoElement, ms: number) {
  if (el.readyState >= HAVE_METADATA) el.currentTime = ms / 1000
}
