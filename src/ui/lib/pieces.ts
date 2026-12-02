import type { Piece, PieceKind, PieceStatus } from "../../shared/project"

// A piece's states, with jove's task states' looks: planned is queued,
// making is running, then in review, then done.
export const PIECE_COLUMNS: PieceStatus[] = ["planned", "making", "review", "done"]
export const STATUS_TITLES: Record<PieceStatus, string> = { planned: "Planned", making: "Making", review: "In review", done: "Done" }
export const STATUS_ICON: Record<PieceStatus, string> = { planned: "queued", making: "running", review: "review", done: "done" }
export const KIND_LABELS: Record<PieceKind, string> = { video: "Video", short: "Short", thumbnail: "Thumbnail", design: "Design" }

// byStatus sorts pieces into their columns: planned and in review in the
// order they came, making by number, done newest first.
export function byStatus(pieces: Piece[]): Record<PieceStatus, Piece[]> {
  const out: Record<PieceStatus, Piece[]> = { planned: [], making: [], review: [], done: [] }
  for (const p of pieces) out[p.status].push(p)
  for (const s of PIECE_COLUMNS) out[s].sort((a, b) => (s === "done" ? b.updatedAt - a.updatedAt : a.number - b.number))
  return out
}
