import { useState, type ReactNode } from "react"
import { ThroughputChart, type DayStats } from "@/components/insights/ThroughputChart"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

// jove's insights pieces: a row of numbers, a panel, a range, and a day by
// day count from times.

export const RANGES = [7, 30, 90]

// perDay counts times (ms) by day over the last n days, a count per series.
export function perDay(series: Record<string, number[]>, n: number): DayStats[] {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const day = 86_400_000
  return Array.from({ length: n }, (_, i) => {
    const from = today.getTime() - (n - 1 - i) * day
    const d = new Date(from)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
    const row: DayStats = { day: key }
    for (const [k, times] of Object.entries(series)) row[k] = times.filter((t) => t >= from && t < from + day).length
    return row
  })
}

export function RangePicker({ days, onDays }: { days: number; onDays: (d: number) => void }) {
  return (
    <div className="inline-flex rounded-md border p-0.5" role="radiogroup" aria-label="Time range">
      {RANGES.map((r) => (
        <button key={r} type="button" role="radio" aria-checked={days === r} onClick={() => onDays(r)} className={cn("rounded px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground", days === r && "bg-accent font-medium text-foreground")}>
          {r}d
        </button>
      ))}
    </div>
  )
}

export function Tiles({ tiles }: { tiles: Array<{ label: string; value: ReactNode; detail?: string }> }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border shadow-xs md:grid-cols-5" data-tiles>
      {tiles.map((t) => (
        <div key={t.label} data-stat={t.label} className="bg-card px-4 py-3">
          <div className="text-xs text-muted-foreground">{t.label}</div>
          <div className="mt-1 text-2xl font-semibold tracking-[-0.02em] tabular-nums">{t.value}</div>
          {t.detail && <div className="mt-0.5 text-xs text-muted-foreground">{t.detail}</div>}
        </div>
      ))}
    </div>
  )
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
      <header className="flex h-10 items-center justify-between border-b px-4">
        <h3 className="text-[13px] font-medium">{title}</h3>
        {action}
      </header>
      {children}
    </section>
  )
}

// MadeChart: exports and pieces approved per day, as jove's finished per day.
export function MadeChart({ exports, done, days }: { exports: number[]; done: number[]; days: number }) {
  const [asTable, setAsTable] = useState(false)
  const rows = perDay({ exported: exports, approved: done }, days)
  return (
    <Panel
      title="Made per day"
      action={
        <Button variant="ghost" size="sm" className="h-6 text-xs text-muted-foreground" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Chart" : "Table"}
        </Button>
      }
    >
      <div className="p-4">
        {asTable ? (
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 text-left font-medium">Day</th>
                <th className="py-1 text-right font-medium">Exported</th>
                <th className="py-1 text-right font-medium">Approved</th>
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((r) => Number(r.exported) + Number(r.approved) > 0)
                .reverse()
                .map((r) => (
                  <tr key={r.day} className="border-t">
                    <td className="py-1.5">{r.day}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.exported}</td>
                    <td className="py-1.5 text-right tabular-nums">{r.approved}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        ) : (
          <ThroughputChart
            days={rows}
            series={[
              { key: "exported", label: "Exported", color: "var(--done)" },
              { key: "approved", label: "Approved", color: "var(--review)" },
            ]}
            label="Made per day"
            nothing="Nothing exported or approved in this range yet"
          />
        )}
      </div>
    </Panel>
  )
}

export function minutes(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m >= 60) return `${Math.floor(m / 60)}h ${m % 60}m`
  if (m >= 1) return `${m}m`
  return ms > 0 ? `${Math.max(1, Math.round(ms / 1000))}s` : "0m"
}
