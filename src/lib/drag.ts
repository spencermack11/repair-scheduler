import type { DragEvent } from 'react'
// What is being dragged right now. Browsers only reveal drag data on drop, so the grid reads this while hovering.
export type Dragged = { type: 'repair'; id: string } | { type: 'visit'; id: string } | null
let current: Dragged = null
export const MIME = 'application/x-repair-scheduler'

export function startDrag(e: DragEvent, what: NonNullable<Dragged>) {
  current = what
  e.dataTransfer.setData(MIME, JSON.stringify(what))
  e.dataTransfer.setData('text/plain', what.id)
  e.dataTransfer.effectAllowed = 'copyMove'
}
export const endDrag = () => { current = null }
export const dragged = () => current
export function readDrop(e: DragEvent): Dragged {
  try {
    const raw = e.dataTransfer.getData(MIME)
    if (raw) return JSON.parse(raw)
  } catch { /* fall back to the remembered drag */ }
  return current
}
