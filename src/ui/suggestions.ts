// What eyeoh offers to do with what's selected, one click each: the request
// sent is written out in full, so the AI knows exactly what's meant.
import type { LayerKind } from "./design-dom"

export type SelectionKind = "none" | "video" | "words" | "design" | LayerKind

export interface Suggestion {
  label: string // on the chip
  request: string // what's asked
}

const s = (label: string, request: string): Suggestion => ({ label, request })

// done lists the labels of suggestions already true of the selection (the
// captions on, the pauses cut), so they aren't offered again.
// setup says EYEOH.md is still empty, so eyeoh offers to set it up first.
export function suggestionsFor(kind: SelectionKind, hasRecording: boolean, done: string[] = [], setup = false): Suggestion[] {
  const all = offers(kind, hasRecording).filter((s) => !done.includes(s.label))
  return setup && kind === "none" ? [s("Set up EYEOH.md", "/init"), ...all] : all
}

function offers(kind: SelectionKind, hasRecording: boolean): Suggestion[] {
  switch (kind) {
    case "none":
      return [
        ...(hasRecording ? [s("Thumbnail for my video", "Make a YouTube thumbnail for my video, using a frame from it.")] : [s("YouTube thumbnail", "Make a YouTube thumbnail.")]),
        s("Launch post", "Make a square launch post."),
        s("End card", "Make an end card."),
      ]
    case "video":
      return [
        s("Cut pauses and fillers", "Cut the long pauses and the filler words."),
        s("Add captions", "Turn on captions."),
        s("Make a thumbnail", "Make a thumbnail for this video, using a frame from it."),
        s("9:16 version", "Make a 9:16 version of this video, for Shorts and Reels."),
      ]
    case "words":
      return [
        s("Cut these", "Cut the selected words."),
        s("Title card here", "Add a title card over the selected words, saying what they're about."),
        s("Zoom in here", "Zoom in while the selected words are said."),
      ]
    case "design":
      return [
        s("3 variations", "Make 3 variations of this design, each as a new board beside it."),
        s("Bolder", "Make this design bolder and more striking."),
        s("Cleaner", "Simplify this design: fewer things, more space."),
        s("Story size", "Make a 9:16 story version of this design."),
      ]
    case "text":
      return [
        s("Shorter", "Make this text shorter, keeping what it says."),
        s("Punchier", "Rewrite this text to be punchier."),
        s("Bigger", "Make this text bigger and bolder."),
        s("Try 3 fonts", "Make 3 variations of this design with this text in different fonts, each as a new board."),
      ]
    case "image":
      return [
        s("Fill the board", "Make this image fill the board."),
        s("Darken it", "Darken this image so text over it reads well."),
        s("Round it", "Round this image's corners and give it a soft shadow."),
      ]
    case "shape":
      return [s("Softer", "Give this shape a softer colour and rounded corners."), s("Make it a button", "Turn this shape into a button with a short label."), s("Match the design", "Restyle this shape to match the rest of the design.")]
    case "group":
      return [s("Tidy the spacing", "Tidy the spacing and alignment inside this group."), s("Centre it", "Centre this group on the board."), s("Restyle", "Restyle this group to match the rest of the design.")]
  }
}

const THINGS: Record<SelectionKind, string> = { none: "", video: "this video", words: "these words", design: "this design", text: "this text", image: "this image", shape: "this shape", group: "this group" }

export function placeholderFor(kind: SelectionKind): string {
  return kind === "none" ? "Ask eyeoh to make something…" : `Ask about ${THINGS[kind]}…`
}
