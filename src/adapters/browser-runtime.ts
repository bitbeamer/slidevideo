import type { Schedule, ScheduledAction, ObservedEvent, AnnotationGeometry, PresentationInspection } from '../contracts.js';
import type { AppliedSkip, StaticSkip } from './capture-compression.js';
export type PlaybackState = {
  version: number; phase: string; events: ObservedEvent[];
  markers: { color: string; observed_ms: number; paint_interval_ms: number; rendered_by_ms: number }[]; failure: string; annotation_geometry?: AnnotationGeometry[];
  applied_skips?: AppliedSkip[];
};
export interface PlaybackRuntime {
  version: number; state: PlaybackState;
  prepare(schedule: Schedule, expectedHashes?: Record<string, string>): Promise<void>;
  play(verifyTiming?: boolean, plannedSkips?: StaticSkip[]): Promise<void>;
  apply(action: ScheduledAction): Promise<void>;
  navigate(index: number, click?: number): Promise<void>;
  inspectTargets(): Promise<PresentationInspection['annotation_targets']>;
  media(id: string): HTMLMediaElement;
  preview?: {
    readonly status: string; readonly elapsedMs: number; readonly durationMs: number;
    play(): Promise<void>; pause(): void; restart(): Promise<void>;
  };
}
export type TimerTracker = {
  hasPending(): boolean;
  hasShadowHost(root: Element): boolean;
  setInternalTimeout(callback: () => void, ms: number): number;
  clearInternalTimeout(id: number): void;
  setInternalInterval(callback: () => void, ms: number): number;
  clearInternalInterval(id: number): void;
};
declare global {
  interface Window {
    __slidevideo: PlaybackRuntime;
    __slidevideoCapture?: { stop(): Promise<number> };
    __slidevideoTimers?: TimerTracker;
    __slidevideoHasInFlightRequests?: () => Promise<boolean>;
  }
}
