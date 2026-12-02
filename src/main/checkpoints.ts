// Checkpoints, as in Claude Code: the project after each of the agent's
// actions in a task, so the creator can go back to any of them, not only
// undo the whole task. They cover what the task did to boards and pages (not
// files it wrote, such as the notes). Going back is an edit like any other,
// so it can be undone too.

import type { Board, Page } from "../shared/project"
import type { BoardChange } from "./projects"

export interface TaskCheckpoints {
  id: string
  request: string // what was asked, for the label
  steps: string[] // the actions, as the chat lists them
  before: { boards: Record<string, Board | null>; pages: Page[] } // every board the task touched, as it was (null: it made it)
  after: Array<{ boards: Record<string, Board>; pages: Page[] }> // after each step: the boards it had changed by then
}

// checkpointsOf makes a task's checkpoints from the project before it and
// the agent's drafts after each step.
export function checkpointsOf(id: string, request: string, steps: string[], boards: Board[], pages: Page[], after: Array<{ boards: Board[]; pages: Page[] }>): TaskCheckpoints {
  const touched = new Set(after.flatMap((s) => s.boards.map((b) => b.id)))
  const strip = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T
  return strip({
    id,
    request,
    steps,
    before: { boards: Object.fromEntries([...touched].map((t) => [t, boards.find((b) => b.id === t) ?? null])), pages },
    after: after.map((s) => ({ boards: Object.fromEntries(s.boards.map((b) => [b.id, b])), pages: s.pages })),
  })
}

// stateAt is the touched boards and the pages at a step (-1: before the task).
export function stateAt(cp: TaskCheckpoints, step: number): { boards: Record<string, Board | null>; pages: Page[] } {
  const s = step >= 0 ? cp.after[step] : undefined
  return { boards: Object.fromEntries(Object.keys(cp.before.boards).map((id) => [id, s?.boards[id] ?? cp.before.boards[id] ?? null])), pages: s?.pages ?? cp.before.pages }
}

// Where a board is on the canvas doesn't count as a change.
const unplaced = (b: Board | null | undefined) => (b ? JSON.stringify({ ...b, at: undefined }) : "null")
const touchesPages = (cp: TaskCheckpoints) => cp.after.some((s) => JSON.stringify(s.pages) !== JSON.stringify(cp.before.pages))

// position is the step the project is at now, as far as this task's boards
// go (the latest that matches), or null if they've changed since.
export function position(cp: TaskCheckpoints, boards: Board[], pages: Page[]): number | null {
  const pagesToo = touchesPages(cp)
  for (let k = cp.after.length - 1; k >= -1; k--) {
    const s = stateAt(cp, k)
    const same = Object.entries(s.boards).every(([id, b]) => unplaced(boards.find((x) => x.id === id)) === unplaced(b))
    if (same && (!pagesToo || JSON.stringify(s.pages) === JSON.stringify(pages))) return k
  }
  return null
}

// rewind is the edit that takes the project to a step of the task (-1:
// before it): the boards as they were then, where they are now on the
// canvas. It refuses if they've changed since, by hand or another task.
export function rewind(cp: TaskCheckpoints, step: number, boards: Board[], pages: Page[]): { changes: BoardChange[]; pages?: Page[] } {
  if (!Number.isInteger(step) || step < -1 || step >= cp.after.length) throw new Error("that step isn't in the task")
  if (position(cp, boards, pages) === null) {
    const changed = Object.entries(stateAt(cp, cp.after.length - 1).boards).find(([id]) => {
      const now = boards.find((x) => x.id === id)
      return Object.keys(cp.before.boards).includes(id) && ![...Array(cp.after.length + 1).keys()].some((k) => unplaced(now) === unplaced(stateAt(cp, k - 1).boards[id]))
    })
    const name = changed ? (boards.find((b) => b.id === changed[0]) ?? changed[1])?.name : null
    throw new Error(`${name ? `"${name}"` : "What this task made"} changed since, so going back would lose that`)
  }
  const target = stateAt(cp, step)
  const changes = Object.entries(target.boards).map(([id, b]): BoardChange => {
    if (!b) return { id, after: null }
    const { at: _at, ...rest } = b
    const now = boards.find((x) => x.id === id)?.at
    return { id, after: (now ? { ...rest, at: now } : rest) as Board }
  })
  return { changes, ...(touchesPages(cp) ? { pages: target.pages } : {}) }
}
