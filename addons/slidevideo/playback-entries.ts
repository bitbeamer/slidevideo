import type { GeometryRequest, ResolvedAnnotation, Schedule, ScheduledAction } from './runtime/contracts.js'
import { geometryRequests } from './runtime/annotation-paint.js'

export type PlaybackEntry = { at: number; order: number } & (
  | { type: 'action'; item: ScheduledAction }
  | { type: 'geometry-start' | 'geometry-end'; request: GeometryRequest }
  | { type: 'annotation-start' | 'annotation-end'; annotation: ResolvedAnnotation }
)

export function playbackEntries(schedule: Schedule): PlaybackEntry[] {
  const entries: PlaybackEntry[] = schedule.actions.map(item => ({ at: item.start_ms, order: 1, type: 'action', item }))
  for (const request of geometryRequests(schedule)) {
    entries.push(
      { at: request.start_ms, order: 2, type: 'geometry-start', request },
      { at: request.end_ms, order: -1, type: 'geometry-end', request },
    )
  }
  for (const annotation of schedule.annotations) {
    entries.push(
      { at: annotation.start_ms, order: 3, type: 'annotation-start', annotation },
      { at: annotation.end_ms, order: -2, type: 'annotation-end', annotation },
    )
  }
  return entries.sort((a, b) => a.at - b.at || a.order - b.order)
}
