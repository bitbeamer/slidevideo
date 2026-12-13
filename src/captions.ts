import { digest, hashFile } from './media.js';
import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Alignment, PlayerChapter, PlayerChapterKind, PresentationInspection, Schedule, SpeechManifest, Storyboard, TranscriptBlock, TranscriptWord } from './contracts.js';
import { requireCondition } from './errors.js';
import { mergeSceneResources } from './resource-extract.js';
import type { SpeechTiming } from './speech.js';

export type CaptionFormat = 'vtt' | 'srt';
export type CaptionSelection = CaptionFormat | 'both' | 'none';

export type CaptionCue = {
  index: number;
  start_ms: number;
  end_ms: number;
  text: string;
};

type TimedWord = {
  text: string;
  start_ms: number;
  end_ms: number;
};

const MAX_LINE_CHARS = 42;
const MAX_LINES_PER_CUE = 2;
const SENTENCE_BREAK_MIN_CHARS = 24;
const CLAUSE_BREAK_MIN_CHARS = 48;

function splitProportionally(text: string, startMs: number, endMs: number): TimedWord[] {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return tokens.length ? [{ text: tokens[0], start_ms: startMs, end_ms: endMs }] : [];
  const totalDur = Math.max(1, endMs - startMs);
  const totalWeight = tokens.reduce((sum, token) => sum + Math.max(1, token.length), 0);
  let consumed = 0;
  return tokens.map((token, index) => {
    const start = startMs + (totalDur * consumed) / totalWeight;
    consumed += Math.max(1, token.length);
    const end = index === tokens.length - 1 ? endMs : startMs + (totalDur * consumed) / totalWeight;
    return { text: token, start_ms: start, end_ms: Math.max(start + 1, end) };
  });
}

function extractTimedWords(alignment: Alignment): TimedWord[] {
  if (!alignment.units.length) return [];
  if (alignment.granularity === 'word' || alignment.granularity === 'phrase') {
    const units = alignment.units;
    const words: TimedWord[] = [];
    const leadSlice = alignment.text.slice(0, units[0].start);
    let pendingPrefix = '';
    if (leadSlice.trim()) {
      if (/\s$/.test(leadSlice)) {
        words.push(...splitProportionally(leadSlice, units[0].start_ms, units[0].start_ms));
      } else {
        const lastWs = leadSlice.search(/\s[^\s]*$/);
        if (lastWs >= 0) {
          const standalone = leadSlice.slice(0, lastWs).trim();
          if (standalone) words.push(...splitProportionally(standalone, units[0].start_ms, units[0].start_ms));
          pendingPrefix = leadSlice.slice(lastWs).trim();
        } else {
          pendingPrefix = leadSlice.trim();
        }
      }
    }
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      const core = unit.text.trim();
      if (!core) continue;
      let text = pendingPrefix ? `${pendingPrefix}${core}` : core;
      pendingPrefix = '';
      const standaloneAfter: string[] = [];
      if (i + 1 < units.length) {
        const gap = alignment.text.slice(unit.end, units[i + 1].start);
        const firstWs = gap.search(/\s/);
        if (firstWs < 0) {
          text += gap;
        } else {
          const suffix = gap.slice(0, firstWs);
          if (suffix) text += suffix;
          const rest = gap.slice(firstWs);
          if (/\s$/.test(rest)) {
            const middle = rest.trim();
            if (middle) standaloneAfter.push(middle);
          } else {
            const lastWs = rest.search(/\s[^\s]*$/);
            const middle = rest.slice(0, lastWs).trim();
            if (middle) standaloneAfter.push(middle);
            pendingPrefix = rest.slice(lastWs).trim();
          }
        }
      } else {
        const tail = alignment.text.slice(unit.end);
        const firstWs = tail.search(/\s/);
        if (firstWs < 0) {
          if (tail) text += tail;
        } else {
          const suffix = tail.slice(0, firstWs);
          if (suffix) text += suffix;
          const rest = tail.slice(firstWs).trim();
          if (rest) standaloneAfter.push(rest);
        }
      }
      words.push(...splitProportionally(text, unit.start_ms, unit.end_ms));
      for (const extra of standaloneAfter) {
        const extraEnd = i + 1 < units.length ? Math.max(unit.end_ms, units[i + 1].start_ms) : unit.end_ms;
        words.push(...splitProportionally(extra, unit.end_ms, extraEnd));
      }
    }
    if (pendingPrefix && words.length > 0) words[words.length - 1].text += pendingPrefix;
    return words;
  }
  // Character granularity: group contiguous non-whitespace characters into words
  const words: TimedWord[] = [];
  let currentText = '';
  let startMs = 0;
  let endMs = 0;
  for (const unit of alignment.units) {
    if (/^\s+$/.test(unit.text)) {
      if (currentText) {
        words.push({ text: currentText, start_ms: startMs, end_ms: endMs });
        currentText = '';
      }
      continue;
    }
    if (!currentText) startMs = unit.start_ms;
    currentText += unit.text;
    endMs = unit.end_ms;
  }
  if (currentText) words.push({ text: currentText, start_ms: startMs, end_ms: endMs });
  return words;
}

function wrapLines(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  const totalChars = words.reduce((sum, w) => sum + w.length, 0) + words.length - 1;
  if (totalChars <= MAX_LINE_CHARS) return words.join(' ');
  // Balance across 2 lines when it fits in 2 lines
  const target = Math.ceil(totalChars / 2);
  let bestSplit = -1;
  let bestDiff = Infinity;
  let leftLen = 0;
  for (let i = 0; i < words.length - 1; i++) {
    leftLen += (i > 0 ? 1 : 0) + words[i].length;
    const rightLen = totalChars - leftLen - 1;
    if (leftLen <= MAX_LINE_CHARS && rightLen <= MAX_LINE_CHARS) {
      const diff = Math.abs(leftLen - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestSplit = i + 1;
      }
    }
  }
  if (bestSplit > 0) {
    return `${words.slice(0, bestSplit).join(' ')}\n${words.slice(bestSplit).join(' ')}`;
  }
  // Greedy wrap (at most MAX_LINES_PER_CUE lines for bounded cues)
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) current = word;
    else if (current.length + 1 + word.length <= MAX_LINE_CHARS) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.join('\n');
}

function fitsInLines(words: readonly { text: string }[], maxLines = MAX_LINES_PER_CUE): boolean {
  let lines = 1;
  let lineLen = 0;
  for (const word of words) {
    if (lineLen === 0) {
      lineLen = word.text.length;
    } else if (lineLen + 1 + word.text.length <= MAX_LINE_CHARS) {
      lineLen += 1 + word.text.length;
    } else {
      lines++;
      if (lines > maxLines) return false;
      lineLen = word.text.length;
    }
  }
  return true;
}

function chunkWordGroups<T extends { text: string }>(words: readonly T[]): T[][] {
  const groups: T[][] = [];
  let current: T[] = [];
  let currentChars = 0;
  const flush = () => {
    if (!current.length) return;
    groups.push(current);
    current = [];
    currentChars = 0;
  };
  for (const word of words) {
    if (current.length > 0 && !fitsInLines([...current, word])) flush();
    current.push(word);
    currentChars = current.length === 1 ? word.text.length : currentChars + 1 + word.text.length;
    const endsSentence = /[.!?]["'”’)\]]*$/.test(word.text);
    const endsClause = /[,;:]["'”’)\]]*$/.test(word.text);
    if ((endsSentence && currentChars >= SENTENCE_BREAK_MIN_CHARS) || (endsClause && currentChars >= CLAUSE_BREAK_MIN_CHARS)) {
      flush();
    }
  }
  flush();
  return groups;
}

export function buildCaptionCues(schedule: Schedule, speech: Pick<SpeechManifest, 'assets'> | { assets: readonly SpeechTiming[] }, audioOriginMs = 0): CaptionCue[] {
  const assets = new Map(speech.assets.map(asset => [asset.id, asset]));
  const rawCues: { start_ms: number; end_ms: number; text: string }[] = [];
  for (const item of schedule.actions) {
    if (item.action.type !== 'speak') continue;
    const asset = assets.get(item.action.segment);
    if (!asset) continue;
    const segStart = item.start_ms + audioOriginMs;
    const segEnd = item.end_ms + audioOriginMs;
    const words = asset.alignment ? extractTimedWords(asset.alignment) : [];
    if (words.length > 0) {
      for (const group of chunkWordGroups(words)) {
        const start = group[0].start_ms;
        const end = group[group.length - 1].end_ms;
        rawCues.push({
          start_ms: Math.max(segStart, segStart + start),
          end_ms: Math.min(segEnd, Math.max(segStart + start + 1, segStart + end)),
          text: wrapLines(group.map(w => w.text).join(' ')),
        });
      }
    } else {
      const plainWords = asset.transcript.original.trim().split(/\s+/).filter(Boolean).map(text => ({ text }));
      const groups = chunkWordGroups(plainWords);
      const totalDuration = Math.max(1, segEnd - segStart);
      const weights = groups.map(group => Math.max(1, group.reduce((sum, w) => sum + w.text.length, 0) + group.length - 1));
      const totalWeight = weights.reduce((sum, w) => sum + w, 0);
      let consumed = 0;
      for (let i = 0; i < groups.length; i++) {
        const start = segStart + (totalDuration * consumed) / totalWeight;
        consumed += weights[i];
        const end = i === groups.length - 1 ? segEnd : segStart + (totalDuration * consumed) / totalWeight;
        rawCues.push({
          start_ms: start,
          end_ms: Math.max(start + 1, end),
          text: wrapLines(groups[i].map(w => w.text).join(' ')),
        });
      }
    }
  }
  const cues: CaptionCue[] = [];
  let prevEnd = 0;
  for (const cue of rawCues) {
    const start_ms = Math.max(prevEnd, Math.round(cue.start_ms));
    const end_ms = Math.max(start_ms + 1, Math.round(cue.end_ms));
    prevEnd = end_ms;
    cues.push({ index: cues.length + 1, start_ms, end_ms, text: cue.text });
  }
  return cues;
}

export function buildTranscriptBlocks(
  schedule: Schedule,
  speechAssets: readonly SpeechTiming[],
  audioOriginMs = 0,
  approximateSegments?: ReadonlySet<string>,
): Map<string, TranscriptBlock[]> {
  const assets = new Map(speechAssets.map(asset => [asset.id, asset]));
  const byScene = new Map<string, TranscriptBlock[]>();
  for (const item of schedule.actions) {
    if (item.action.type !== 'speak') continue;
    const asset = assets.get(item.action.segment);
    if (!asset) continue;
    const segStart = item.start_ms + audioOriginMs;
    const segEnd = item.end_ms + audioOriginMs;
    const rawWords = asset.alignment
      ? extractTimedWords(asset.alignment)
      : splitProportionally(asset.transcript.original, 0, Math.max(1, segEnd - segStart));
    const words: TranscriptWord[] = rawWords.map(w => {
      const start = Math.max(segStart, segStart + w.start_ms);
      const end = Math.min(segEnd, Math.max(start + 1, segStart + w.end_ms));
      return { text: w.text, start_ms: Math.round(start), end_ms: Math.round(end) };
    });
    const block: TranscriptBlock = {
      segment: asset.id,
      start_ms: Math.round(segStart),
      end_ms: Math.round(segEnd),
      text: asset.transcript.original,
      ...(approximateSegments?.has(asset.id) ? { approximate: true } : {}),
      words,
    };
    const list = byScene.get(item.scene) ?? [];
    list.push(block);
    byScene.set(item.scene, list);
  }
  return byScene;
}

export function buildPlayerChapters(
  story: Storyboard,
  schedule: Schedule,
  speechAssets: readonly SpeechTiming[],
  options?: {
    inspection?: PresentationInspection;
    audioOriginMs?: number;
    approximate?: readonly string[];
  },
): PlayerChapter[] {
  const approximateSet = options?.approximate?.length ? new Set(options.approximate) : undefined;
  const transcriptByScene = buildTranscriptBlocks(schedule, speechAssets, options?.audioOriginMs ?? 0, approximateSet);
  const storySceneById = new Map(story.scenes.map(scene => [scene.id, scene]));
  const slideResourcesById = new Map(
    (options?.inspection?.slides ?? [])
      .filter(slide => slide.resources)
      .map(slide => [slide.id, slide.resources!]),
  );

  const visitedSlidesByScene = new Map<string, string[]>();
  for (const item of schedule.actions) {
    if (item.action.type !== 'slide') continue;
    const list = visitedSlidesByScene.get(item.scene) ?? [];
    if (!list.includes(item.action.target)) list.push(item.action.target);
    visitedSlidesByScene.set(item.scene, list);
  }

  const sceneEntries: {
    id: string;
    sceneId: string;
    partitionByInterval: boolean;
    title: string;
    kind: PlayerChapterKind;
    start_ms: number;
    end_ms: number;
    slideId?: string;
    isStart?: boolean;
  }[] =
    schedule.scenes?.length
      ? schedule.scenes.map(scene => {
          const defaultTitle = scene.kind === 'card' ? scene.card.title : scene.id;
          return {
            id: scene.id,
            sceneId: scene.id,
            partitionByInterval: false,
            title: scene.title ?? defaultTitle,
            kind: scene.kind,
            start_ms: scene.start_ms,
            end_ms: scene.end_ms,
            ...(scene.kind === 'slide' ? { slideId: scene.slide } : {}),
            isStart: true,
          };
        })
      : (() => {
          const slideActions = schedule.actions.filter(item => item.action.type === 'slide');
          const seenIds = new Map<string, number>();
          return slideActions.map((item, idx) => {
            const target = item.action.type === 'slide' ? item.action.target : '';
            const storyScene = storySceneById.get(item.scene);
            const isStart = item.id === `${item.scene}:slide`;
            const baseId = isStart ? item.scene : `${item.scene} · ${target}`;
            const count = (seenIds.get(baseId) ?? 0) + 1;
            seenIds.set(baseId, count);
            return {
              id: count === 1 ? baseId : `${baseId} (${count})`,
              sceneId: item.scene,
              partitionByInterval: true,
              title: (isStart ? storyScene?.title : undefined) ?? (isStart ? item.scene : target),
              kind: 'slide' as const,
              start_ms: item.start_ms,
              end_ms: slideActions[idx + 1]?.start_ms ?? schedule.duration_ms,
              slideId: target,
              isStart,
            };
          });
        })();

  return sceneEntries.map((entry, idx) => {
    const storyScene = entry.isStart ? storySceneById.get(entry.sceneId) : undefined;
    const slideIds = new Set<string>(entry.partitionByInterval ? [] : (visitedSlidesByScene.get(entry.sceneId) ?? []));
    if (entry.slideId) slideIds.add(entry.slideId);
    const autoResources = [...slideIds].map(slideId => slideResourcesById.get(slideId));
    const merged = mergeSceneResources(autoResources, storyScene?.resources);
    const sceneBlocks = transcriptByScene.get(entry.sceneId) ?? [];
    const transcript = entry.partitionByInterval
      ? sceneBlocks.filter(block =>
          block.start_ms >= entry.start_ms
          && (idx === sceneEntries.length - 1 ? block.start_ms <= entry.end_ms : block.start_ms < entry.end_ms),
        )
      : sceneBlocks;
    return {
      id: entry.id,
      index: idx + 1,
      title: entry.title,
      kind: entry.kind,
      start_ms: Math.round(entry.start_ms),
      end_ms: Math.round(entry.end_ms),
      transcript,
      links: merged.links,
      snippets: merged.snippets,
    };
  });
}

function formatTimestamp(ms: number, decimalSep: '.' | ','): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const minutes = Math.floor((clamped % 3_600_000) / 60_000);
  const seconds = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}${decimalSep}${String(millis).padStart(3, '0')}`;
}

function escapeVttText(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function formatWebVtt(cues: readonly CaptionCue[]): string {
  const blocks = ['WEBVTT'];
  for (const cue of cues) {
    blocks.push(`${cue.index}\n${formatTimestamp(cue.start_ms, '.')} --> ${formatTimestamp(cue.end_ms, '.')}\n${escapeVttText(cue.text)}`);
  }
  return `${blocks.join('\n\n')}\n`;
}

function formatSrt(cues: readonly CaptionCue[]): string {
  if (!cues.length) return '';
  const blocks = cues.map(cue => `${cue.index}\n${formatTimestamp(cue.start_ms, ',')} --> ${formatTimestamp(cue.end_ms, ',')}\n${cue.text}`);
  return `${blocks.join('\n\n')}\n`;
}

export async function writeCaptions(
  schedule: Schedule,
  speech: SpeechManifest,
  selection: CaptionSelection,
  basePath: string,
  audioOriginMs = 0,
  options?: {
    protectExisting?: boolean;
    owned?: Record<string, string>;
    onPublished?: (path: string, hash: string) => Promise<void>;
  },
): Promise<Partial<Record<CaptionFormat, string>>> {
  if (selection === 'none') return {};
  const formats: CaptionFormat[] = selection === 'both' ? ['vtt', 'srt'] : [selection];
  const cues = buildCaptionCues(schedule, speech, audioOriginMs);
  const written: Partial<Record<CaptionFormat, string>> = {};
  const pending = new Map<string, string>();
  for (const format of formats) {
    const destination = `${basePath}.${format}`;
    const content = format === 'vtt' ? formatWebVtt(cues) : formatSrt(cues);
    written[format] = destination;
    if (options?.protectExisting) {
      const existing = await lstat(destination).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
      });
      if (existing) {
        const expected = options.owned?.[destination];
        requireCondition(existing.isFile() && expected === digest(content) && await hashFile(destination) === expected,
          'OUTPUT_EXISTS', `Caption output already exists: ${destination}`);
        continue;
      }
    }
    pending.set(destination, content);
  }
  for (const [destination, content] of pending) {
    await mkdir(dirname(destination), { recursive: true });
    if (!options?.protectExisting) {
      await writeFile(destination, content, 'utf8');
      continue;
    }
    const temporary = `${destination}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, content, { flag: 'wx' });
      await link(temporary, destination);
      await options.onPublished?.(destination, digest(content));
    } catch (error) {
      requireCondition((error as NodeJS.ErrnoException).code !== 'EEXIST', 'OUTPUT_EXISTS', `Caption output already exists: ${destination}`);
      throw error;
    } finally {
      await rm(temporary, { force: true });
    }
  }
  return written;
}
