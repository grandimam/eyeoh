// What a drag from the media carries: a recording (by its source) or a file
// in the folder, by its path; dropped on the canvas it becomes a board.
export type DraggedAsset = { kind: "recording"; sourceId: string; path: string } | { kind: "file"; path: string }
export const ASSET_MIME = "application/x-eyeoh-asset"
