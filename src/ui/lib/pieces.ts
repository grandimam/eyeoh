import type { PieceKind, PieceStatus } from "../../shared/project"

// A piece's states, with jove's task states' looks: planned is queued,
// making is running, then in review, then done.
export const PIECE_COLUMNS: PieceStatus[] = ["planned", "making", "review", "done"]
export const STATUS_TITLES: Record<PieceStatus, string> = { planned: "Planned", making: "Making", review: "In review", done: "Done" }
export const STATUS_ICON: Record<PieceStatus, string> = { planned: "queued", making: "running", review: "review", done: "done" }
export const KIND_LABELS: Record<PieceKind, string> = { video: "Video", short: "Short", thumbnail: "Thumbnail", design: "Design" }
