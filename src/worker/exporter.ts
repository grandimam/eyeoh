// Export: renders a board to a video file with ffmpeg, from the original
// recordings at full quality, never from the working copies. Each clip is
// trimmed to whole frames of the output, scaled to fit it, and given a short
// fade in and out of its audio so cuts don't pop; then the clips play back to
// back, with the board's audio settings applied to the whole, and captions
// (drawn by jove, see src/main/render.ts) laid over the picture.
// See docs/design.md, "Architecture".
import fs from "node:fs"
import { BIN_DIR_ENV, binPath } from "../shared/bins"
import { baseRect, cameraExpressions, isWhole, type CameraSetup } from "../shared/camera"
import type { Encode } from "../shared/presets"
import type { Audio, Clip, Framing, Output, Zoom } from "../shared/project"
import { blends, TRANSITIONS } from "../shared/transitions"
import { progressMs } from "./parse"
import { run } from "./run"

export interface ExportSource {
  file: string
  hasAudio: boolean
  width?: number // for framing and zooms
  height?: number
}

export interface ExportOptions {
  sources: Record<string, ExportSource> // by source id
  clips: Clip[]
  output: Output
  audio: Audio
  // What goes over the video, drawn by jovio. Captions: an ffconcat list of
  // transparent PNG strips, laid over the bottom of the frame. Stills: whole
  // transparent frames (title and end cards), each shown for a while, in the
  // board's time. Captions go on top.
  overlay?: { list: string; height: number }
  stills?: Array<{ file: string; atMs: number; durationMs: number }>
  // How the recording fills the frame: a crop for another shape, and zooms.
  camera?: { framing: Framing; zooms: Zoom[] }
  fade?: { inMs: number; outMs: number } // from and to black, picture and sound
  effects?: string[] // the library's looks, effects and transitions, as filter chains, times in (library.ts exportChain)
  musicFile?: string // the music's file, where it is (audio.music says how loud)
  // What's on top: recordings (pictures made into them too) over the picture
  // for a while, in the board's time, each filling its box (fractions of the
  // frame), under titles and captions; their sound mixed in at its volume.
  overlays?: Array<{ file: string; hasAudio: boolean; inMs: number; atMs: number; durationMs: number; box: { x: number; y: number; w: number; h: number }; volume: number }>
  // Sounds played at a moment, over the voice: voiceovers, sound effects.
  sounds?: Array<{ file: string; inMs: number; atMs: number; durationMs: number; volume: number }>
  // The file's size and quality, scaled at the very end; the board's own
  // size by default.
  encode?: Encode
  dest: string // an .mp4; written whole or not at all
  binDir?: string
}

export interface ExportProgress {
  overall: number // 0 to 1
}

export interface ExportResult {
  file: string
  durationMs: number
  sizeBytes: number
}

export async function exportVideo(o: ExportOptions, onProgress: (p: ExportProgress) => void = () => {}): Promise<ExportResult> {
  const ffmpeg = binPath("ffmpeg", o.binDir ?? process.env[BIN_DIR_ENV])
  const { args, durationMs } = exportArgs(o)
  const tmp = `${o.dest}.part`
  onProgress({ overall: 0 })
  try {
    await run(ffmpeg, [...args, tmp], {
      onStdoutLine: (line) => {
        const at = progressMs(line)
        if (at !== null && durationMs > 0) onProgress({ overall: Math.min(0.99, at / durationMs) })
      },
    })
    fs.renameSync(tmp, o.dest)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
  onProgress({ overall: 1 })
  return { file: o.dest, durationMs, sizeBytes: fs.statSync(o.dest).size }
}

// exportArgs builds ffmpeg's arguments, all but the output file, and says how
// long the result will be.
export function exportArgs(o: ExportOptions): { args: string[]; durationMs: number } {
  if (o.clips.length === 0) throw new Error("there's nothing to export: every part of this board is cut")
  const fps = o.output.fps
  const width = even(o.output.width)
  const height = even(o.output.height)
  const overlays = (o.overlays ?? []).filter((x) => x.durationMs > 0)
  const sounds = (o.sounds ?? []).filter((x) => x.durationMs > 0 && x.volume > 0)
  const heard = overlays.filter((x) => x.hasAudio && x.volume > 0)
  const withAudio = o.clips.some((c) => o.sources[c.source]?.hasAudio) || sounds.length > 0 || heard.length > 0
  const fade = Math.max(0, o.audio.crossfadeMs) / 2 / 1000 // each side of a cut

  // With a camera that moves or crops, the clips stay at the recording's own
  // size until the camera has picked its part; otherwise they go straight
  // to the board's size.
  const first = o.sources[o.clips[0]!.source]
  const source = { width: even(first?.width ?? width), height: even(first?.height ?? height) }
  const camera: CameraSetup | null = o.camera ? { ...o.camera, source, output: { width, height } } : null
  const moving = camera !== null && !isWhole(camera)
  const work = moving ? source : { width, height }

  // One input per source, read from start to end. A clip that goes back in
  // its source gets an input of its own, so no input ever has to wait.
  const inputs: Array<{ file: string; endMs: number }> = []
  const filters: string[] = []
  const pads: string[] = []
  let totalFrames = 0
  // Transitions (src/shared/transitions.ts): in whole frames, the incoming
  // clip's lead before its start and the outgoing clip's tail past its end.
  const blendList = blends(o.clips)
  const lead = new Map(blendList.map((b) => [b.index, Math.round((b.beforeMs * fps) / 1000)]))
  const tail = new Map(blendList.map((b) => [b.index - 1, Math.round((b.afterMs * fps) / 1000)]))
  const extLen: number[] = [] // each clip's length with its lead and tail, in frames
  o.clips.forEach((c, i) => {
    const s = o.sources[c.source]
    if (!s) throw new Error(`clip ${i + 1} plays a source that isn't in the project`)
    const pre = lead.get(i) ?? 0
    const post = tail.get(i) ?? 0
    const fromMs = c.inMs - (pre * 1000) / fps
    let k = inputs.findIndex((inp) => inp.file === s.file && inp.endMs <= fromMs)
    if (k < 0) k = inputs.push({ file: s.file, endMs: 0 }) - 1
    inputs[k]!.endMs = c.outMs + (post * 1000) / fps

    const frames = Math.max(1, Math.round(((c.outMs - c.inMs) * fps) / 1000))
    totalFrames += frames
    extLen.push(frames + pre + post)
    const len = (frames + pre + post) / fps
    const start = Math.max(0, fromMs / 1000)
    const end = start + len
    filters.push(
      `[${k}:v:0]trim=start=${sec(start)}:end=${sec(end)},setpts=PTS-STARTPTS,` +
        `scale=${work.width}:${work.height}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=${work.width}:${work.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,` +
        `fps=${fps},tpad=stop_mode=clone:stop_duration=${sec(len)},trim=duration=${sec(len)},format=yuv420p[v${i}]`,
    )
    if (withAudio) {
      const f = Math.min(fade, len / 2)
      const fades = f > 0 ? `,afade=t=in:st=0:d=${sec(f)},afade=t=out:st=${sec(len - f)}:d=${sec(f)}` : ""
      if (s.hasAudio) {
        filters.push(`[${k}:a:0]atrim=start=${sec(start)}:end=${sec(end)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${sec(len)},atrim=duration=${sec(len)}${fades}[a${i}]`)
      } else {
        filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${sec(len)}[a${i}]`)
      }
      pads.push(`[v${i}][a${i}]`)
    } else {
      pads.push(`[v${i}]`)
    }
  })
  // After the clips: the camera, then what's on top, then the stills, then
  // the captions (each an input of its own), then the file's size. The
  // inputs after the recordings, in order: what's on top, the stills, the
  // captions, the sounds, the music.
  const stills = (o.stills ?? []).filter((s) => s.durationMs > 0)
  const music = o.audio.music && o.musicFile ? o.audio.music : null
  let next = inputs.length
  const overlayAt = overlays.map(() => next++)
  const stillAt = stills.map(() => next++)
  const captionsAt = o.overlay ? next++ : -1
  const soundAt = withAudio ? sounds.map(() => next++) : []
  const musicAt = withAudio && music ? next++ : -1
  if (blendList.length === 0) {
    filters.push(`${pads.join("")}concat=n=${o.clips.length}:v=1:a=${withAudio ? 1 : 0}[vc]${withAudio ? "[cat]" : ""}`)
  } else {
    // The clips between blends play back to back, as a group; each group
    // then blends into the next (xfade, and acrossfade for the sound), the
    // blend starting its lead before the cut. A group's length includes its
    // tail and the next one's lead, so the whole is the cut's length.
    const groups: number[][] = [[]]
    o.clips.forEach((_, i) => {
      if (lead.has(i) && i > 0) groups.push([])
      groups[groups.length - 1]!.push(i)
    })
    const groupLen = groups.map((g) => g.reduce((n, i) => n + extLen[i]!, 0))
    groups.forEach((g, gi) => {
      filters.push(`${g.map((i) => pads[i]).join("")}concat=n=${g.length}:v=1:a=${withAudio ? 1 : 0}[gv${gi}]${withAudio ? `[ga${gi}]` : ""}`)
    })
    let v0 = "gv0"
    let a0 = "ga0"
    let at = groupLen[0]! // frames so far, blends taken off
    for (let gi = 1; gi < groups.length; gi++) {
      const first = groups[gi]![0]!
      const b = blendList.find((x) => x.index === first)!
      const d = (lead.get(first) ?? 0) + (tail.get(first - 1) ?? 0)
      const isLast = gi === groups.length - 1
      const vOut = isLast ? "vc" : `xv${gi}`
      filters.push(`[${v0}][gv${gi}]xfade=transition=${TRANSITIONS[b.kind].xfade}:duration=${sec(d / fps)}:offset=${sec((at - d) / fps)}[${vOut}]`)
      if (withAudio) {
        const aOut = isLast ? "cat" : `xa${gi}`
        filters.push(`[${a0}][ga${gi}]acrossfade=d=${sec(d / fps)}:c1=tri:c2=tri[${aOut}]`)
        a0 = aOut
      }
      v0 = vOut
      at += groupLen[gi]! - d
    }
  }
  let v = "vc"
  if (moving) {
    filters.push(`[vc]${cameraFilter(camera, work, { width, height }, fps)}[vcam]`)
    v = "vcam"
  }
  // The library's looks and effects, on the picture: under titles and captions.
  const fx = (o.effects ?? []).filter(Boolean)
  if (fx.length > 0) {
    filters.push(`[${v}]${fx.join(",")}[vfx]`)
    v = "vfx"
  }
  // What's on top: each from its moment, cropped to fill its box.
  overlays.forEach((ov, i) => {
    const bw = even(ov.box.w * width)
    const bh = even(ov.box.h * height)
    const bx = Math.min(width - bw, Math.max(0, Math.round(ov.box.x * width)))
    const by = Math.min(height - bh, Math.max(0, Math.round(ov.box.y * height)))
    const at = ov.atMs / 1000
    filters.push(
      `[${overlayAt[i]}:v:0]setpts=PTS-STARTPTS,fps=${fps},scale=${bw}:${bh}:force_original_aspect_ratio=increase:flags=lanczos,crop=${bw}:${bh},setsar=1,format=yuv420p,setpts=PTS+${sec(at)}/TB[ov${i}]`,
      `[${v}][ov${i}]overlay=x=${bx}:y=${by}:eof_action=pass:format=yuv420:enable='between(t,${sec(at)},${sec(at + ov.durationMs / 1000)})'[vo${i}]`,
    )
    v = `vo${i}`
  })
  stills.forEach((s, i) => {
    const from = sec(s.atMs / 1000)
    const to = sec((s.atMs + s.durationMs) / 1000)
    filters.push(`[${v}][${stillAt[i]}:v]overlay=x=0:y=0:eof_action=repeat:format=yuv420:enable='between(t,${from},${to})'[s${i}]`)
    v = `s${i}`
  })
  if (o.overlay) {
    filters.push(`[${v}][${captionsAt}:v]overlay=x=0:y=main_h-overlay_h:eof_action=repeat:format=yuv420[cc]`)
    v = "cc"
  }
  const enc = o.encode ?? { width, height, crf: 19, audioKbps: 192 }
  const resize = enc.width !== width || enc.height !== height ? `scale=${even(enc.width)}:${even(enc.height)}:flags=lanczos,setsar=1,` : ""
  // Fades from and to black, over everything: titles and captions too.
  const total = totalFrames / fps
  const fadeIn = Math.min((o.fade?.inMs ?? 0) / 1000, total / 2)
  const fadeOut = Math.min((o.fade?.outMs ?? 0) / 1000, total / 2)
  const fades = [fadeIn > 0 ? `fade=t=in:st=0:d=${sec(fadeIn)}` : "", fadeOut > 0 ? `fade=t=out:st=${sec(total - fadeOut)}:d=${sec(fadeOut)}` : ""].filter(Boolean)
  filters.push(`[${v}]${fades.length ? `${fades.join(",")},` : ""}${resize}format=yuv420p[vout]`)
  if (withAudio) {
    // The voice: cleaned, at its volume; then the music under it (looped,
    // at its level, dipping while the voice speaks if ducked); then the
    // fades; then the loudness, of the whole mix.
    const voice: string[] = []
    if (o.audio.denoise) voice.push("afftdn=nf=-25")
    if ((o.audio.volume ?? 100) !== 100) voice.push(`volume=${((o.audio.volume ?? 100) / 100).toFixed(3)}`)
    let a = "cat"
    if (voice.length) {
      filters.push(`[cat]${voice.join(",")}[voice]`)
      a = "voice"
    }
    if (music) {
      const m = musicAt
      filters.push(`[${m}:a:0]aformat=sample_rates=48000:channel_layouts=stereo,volume=${(music.volume / 100).toFixed(3)},atrim=duration=${sec(total)},apad=whole_dur=${sec(total)}[mus]`)
      if (music.duck) {
        filters.push(`[${a}]asplit=2[vmix][vkey]`, `[mus][vkey]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=350[ducked]`, `[vmix][ducked]amix=inputs=2:duration=first:normalize=0[mixed]`)
      } else {
        filters.push(`[${a}][mus]amix=inputs=2:duration=first:normalize=0[mixed]`)
      }
      a = "mixed"
    }
    // What's on top that's heard, and the sounds: each from its moment.
    const extra: string[] = []
    const delayed = (input: string, volume: number, atMs: number, label: string) => {
      const d = Math.round(atMs)
      filters.push(`[${input}]asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,volume=${(volume / 100).toFixed(3)}${d > 0 ? `,adelay=${d}|${d}` : ""},apad=whole_dur=${sec(total)},atrim=duration=${sec(total)}[${label}]`)
      extra.push(`[${label}]`)
    }
    overlays.forEach((ov, i) => ov.hasAudio && ov.volume > 0 && delayed(`${overlayAt[i]}:a:0`, ov.volume, ov.atMs, `oa${i}`))
    sounds.forEach((snd, i) => delayed(`${soundAt[i]}:a:0`, snd.volume, snd.atMs, `sa${i}`))
    if (extra.length > 0) {
      filters.push(`[${a}]${extra.join("")}amix=inputs=${extra.length + 1}:duration=first:normalize=0[withsounds]`)
      a = "withsounds"
    }
    const after: string[] = []
    if (fadeIn > 0) after.push(`afade=t=in:st=0:d=${sec(fadeIn)}`)
    if (fadeOut > 0) after.push(`afade=t=out:st=${sec(total - fadeOut)}:d=${sec(fadeOut)}`)
    if (o.audio.loudnessLufs !== null) after.push(`loudnorm=I=${o.audio.loudnessLufs}:TP=-1.5:LRA=11`, "aresample=48000")
    filters.push(`[${a}]${after.length ? after.join(",") : "anull"}[aout]`)
  }

  const args = ["-y", "-v", "error", "-nostats", "-progress", "pipe:1"]
  for (const inp of inputs) args.push("-i", inp.file)
  for (const ov of overlays) args.push("-ss", sec(ov.inMs / 1000), "-t", sec(ov.durationMs / 1000), "-i", ov.file)
  for (const s of stills) args.push("-i", s.file)
  if (o.overlay) args.push("-f", "concat", "-safe", "0", "-i", o.overlay.list)
  if (withAudio) for (const snd of sounds) args.push("-ss", sec(snd.inMs / 1000), "-t", sec(snd.durationMs / 1000), "-i", snd.file)
  if (withAudio && music) args.push("-stream_loop", "-1", "-i", o.musicFile!)
  args.push("-filter_complex", filters.join(";"), "-map", "[vout]")
  args.push("-c:v", "libx264", "-preset", "fast", "-crf", String(enc.crf), "-pix_fmt", "yuv420p")
  if (withAudio) args.push("-map", "[aout]", "-c:a", "aac", "-b:a", `${enc.audioKbps}k`)
  args.push("-movflags", "+faststart", "-f", "mp4")
  return { args, durationMs: Math.round((totalFrames / fps) * 1000) }
}

// cameraFilter picks the camera's part of each frame and brings it to the
// board's size. A still crop is a plain crop; zooms go through perspective,
// which maps the moving rect onto the whole frame at sub-pixel precision
// (smoother than zoompan) every frame, from cameraExpressions, the same
// numbers the stage uses.
function cameraFilter(c: CameraSetup, work: { width: number; height: number }, out: { width: number; height: number }, fps: number): string {
  const toOutput =
    c.framing.mode === "fit"
      ? `scale=${out.width}:${out.height}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=${out.width}:${out.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`
      : `scale=${out.width}:${out.height}:flags=lanczos,setsar=1`
  if (c.zooms.length === 0 && !((c.framing.path?.length ?? 0) > 1 && c.framing.mode === "fill")) {
    if (c.framing.mode === "fit") return toOutput
    const r = baseRect(c)
    const w = even(r.w * work.width)
    const h = even(r.h * work.height)
    const x = Math.min(work.width - w, Math.max(0, Math.round(r.x * work.width)))
    const y = Math.min(work.height - h, Math.max(0, Math.round(r.y * work.height)))
    return `crop=${w}:${h}:${x}:${y},${toOutput}`
  }
  const e = cameraExpressions(c, work.width, work.height, `(in/${fps})`)
  const X = e.x
  const Y = e.y
  const R = `(${e.x})+(${e.w})`
  const B = `(${e.y})+(${e.h})`
  return `perspective=x0='${X}':y0='${Y}':x1='${R}':y1='${Y}':x2='${X}':y2='${B}':x3='${R}':y3='${B}':interpolation=cubic:sense=source:eval=frame,${toOutput}`
}

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2)
}

function sec(s: number): string {
  return s.toFixed(6).replace(/\.?0+$/, "") || "0"
}
