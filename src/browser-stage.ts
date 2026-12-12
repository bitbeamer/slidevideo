import type { AnnotationGeometry, GeometryRequest, Rectangle, ResolvedTextTarget } from './contracts.js';
import type { ViewTransform } from './annotation-paint.js';

export type StagePlaybackPosition = { slide: string; visit: string; click: number; index: number };
export type StageElements = {
  viewport: HTMLElement;
  stage: HTMLElement;
  cameraTarget?: HTMLElement;
};
export type StageHost = {
  getStage(index: number): StageElements;
};

type Measurement = {
  fragments: Rectangle[];
  content: Rectangle;
  slide: Rectangle;
  viewport: { width: number; height: number };
  elements: Element[];
};
type DomCharSpan = { startNode: Text; startOffset: number; endNode: Text; endOffset: number };

const INLINE_FLOW_DISPLAY = new Set([
  'inline',
  'contents',
  'ruby',
  'ruby-base',
  'ruby-text',
  'ruby-base-container',
  'ruby-text-container',
]);
const ATOMIC_INLINE_DISPLAY = new Set([
  'inline-block',
  'inline-flex',
  'inline-grid',
  'inline-table',
]);
const SKIPPED_TEXT_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE',
  'DEFS', 'MARKER', 'CLIPPATH', 'MASK', 'PATTERN',
  'LINEARGRADIENT', 'RADIALGRADIENT', 'FILTER', 'TITLE', 'DESC', 'METADATA',
]);
const SKIPPED_INSPECT_SVG_TAGS = new Set([
  'DEFS', 'MARKER', 'CLIPPATH', 'MASK', 'PATTERN',
  'LINEARGRADIENT', 'RADIALGRADIENT', 'STOP', 'FILTER',
  'TITLE', 'DESC', 'METADATA', 'STYLE', 'SCRIPT',
]);
const PREFERRED_DATA_ATTRS = ['data-testid', 'data-id', 'data-node', 'data-target', 'data-name'];

const rectangle = (rect: DOMRect): Rectangle => ({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
const within = (inner: Rectangle, outer: Rectangle) =>
  inner.x >= outer.x - 0.25 &&
  inner.y >= outer.y - 0.25 &&
  inner.x + inner.width <= outer.x + outer.width + 0.25 &&
  inner.y + inner.height <= outer.y + outer.height + 0.25;

function parentElementOrHost(element: Element): Element | null {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

export function queryAllDeep(root: Element, selector: string): Element[] {
  const results: Element[] = [];
  const seen = new Set<Element>();
  const collect = (scope: ParentNode) => {
    for (const match of scope.querySelectorAll(selector)) {
      if (!seen.has(match)) {
        seen.add(match);
        results.push(match);
      }
    }
    for (const el of scope.querySelectorAll('*')) {
      if (el.shadowRoot) collect(el.shadowRoot);
    }
  };
  collect(root);
  return results;
}

function allElementsDeep(root: Element): Element[] {
  const results: Element[] = [];
  const collect = (scope: ParentNode) => {
    for (const el of scope.querySelectorAll('*')) {
      results.push(el);
      if (el.shadowRoot) collect(el.shadowRoot);
    }
  };
  collect(root);
  return results;
}

function computedStyle(element: Element): CSSStyleDeclaration {
  const view = element.ownerDocument?.defaultView ?? globalThis;
  return view.getComputedStyle(element);
}

function isElementVisible(element: Element): boolean {
  const style = computedStyle(element);
  if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0) return false;
  if (style.display === 'contents') {
    const parent = parentElementOrHost(element);
    return parent ? isElementVisible(parent) : true;
  }
  if (typeof element.checkVisibility === 'function') {
    return element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  return true;
}

function axisAligned(element: Element, allowRotated: boolean) {
  const style = getComputedStyle(element);
  if (style.clipPath !== 'none' || style.maskImage !== 'none' || style.clip !== 'auto') {
    throw new Error('Clipped or masked targets are unsupported');
  }
  if (allowRotated) return;
  if (style.rotate !== 'none' && style.rotate !== '0deg') throw new Error('Rotated targets are unsupported');
  if (style.scale.split(/\s+/).some(value => Number(value) < 0)) throw new Error('Reflected targets are unsupported');
  if (style.transform !== 'none') {
    const matrix = new DOMMatrixReadOnly(style.transform);
    if (!matrix.is2D || Math.abs(matrix.b) > 0.00001 || Math.abs(matrix.c) > 0.00001 || matrix.a <= 0 || matrix.d <= 0) {
      throw new Error('Rotated, skewed or reflected targets are unsupported');
    }
  }
}

function checkSvgMatrix(element: Element, allowRotated: boolean) {
  const svgGraphics = element instanceof SVGGraphicsElement
    ? element
    : element.closest('svg') as SVGGraphicsElement | null;
  if (!svgGraphics || typeof svgGraphics.getScreenCTM !== 'function') return;
  const matrix = svgGraphics.getScreenCTM();
  if (!matrix) throw new Error('SVG target has unavailable screen transform');
  const det = matrix.a * matrix.d - matrix.b * matrix.c;
  if (Math.abs(det) < 1e-9) throw new Error('Degenerate SVG transform is unsupported');
  if (!allowRotated && (Math.abs(matrix.b) > 0.00001 || Math.abs(matrix.c) > 0.00001 || matrix.a <= 0 || matrix.d <= 0)) {
    throw new Error('Rotated, skewed or reflected SVG targets are unsupported');
  }
}

function ancestorClipRect(ancestor: Element): Rectangle {
  const clip = rectangle(ancestor.getBoundingClientRect());
  if (ancestor instanceof HTMLElement && ancestor.offsetWidth && ancestor.offsetHeight) {
    const scaleX = clip.width / ancestor.offsetWidth;
    const scaleY = clip.height / ancestor.offsetHeight;
    clip.x += ancestor.clientLeft * scaleX;
    clip.y += ancestor.clientTop * scaleY;
    clip.width = ancestor.clientWidth * scaleX;
    clip.height = ancestor.clientHeight * scaleY;
  }
  return clip;
}

type BoundsOptions = {
  allowOffscreen: boolean;
  allowRotated: boolean;
  stage: HTMLElement;
  cameraTarget: HTMLElement;
  activeView: ViewTransform | undefined;
};

function visibleBounds(element: Element, content: HTMLElement, options: BoundsOptions): Rectangle {
  if (!isElementVisible(element)) throw new Error('Target is hidden');
  const bounds = rectangle(element.getBoundingClientRect());
  if (!(bounds.width > 0 && bounds.height > 0)) throw new Error('Target has empty bounds');
  const contentRect = rectangle(content.getBoundingClientRect());
  if (!options.allowOffscreen && !within(bounds, contentRect)) {
    throw new Error('Target is clipped by the slide-content rectangle');
  }
  for (let ancestor: Element | null = element; ancestor; ancestor = parentElementOrHost(ancestor)) {
    if (ancestor === options.cameraTarget) break;
    axisAligned(ancestor, options.allowRotated);
    const style = getComputedStyle(ancestor);
    const isFrameBoundary = ancestor === options.stage || ancestor === content;
    if (ancestor !== element && !isFrameBoundary && /(hidden|clip|scroll|auto)/.test(`${style.overflowX} ${style.overflowY}`)) {
      const clip = ancestorClipRect(ancestor);
      if (!within(bounds, clip)) throw new Error('Target is clipped by an ancestor');
    }
    if (ancestor === content) break;
  }
  checkSvgMatrix(element, options.allowRotated);
  return bounds;
}

function checkTextAncestors(element: Element, bounds: Rectangle, content: HTMLElement, contentRect: Rectangle, options: BoundsOptions) {
  if (!isElementVisible(element)) throw new Error('Target is hidden');
  if (!(bounds.width > 0 && bounds.height > 0)) throw new Error('Target has empty bounds');
  if (!options.allowOffscreen && !within(bounds, contentRect)) {
    throw new Error('Target is clipped by the slide-content rectangle');
  }
  for (let ancestor: Element | null = element; ancestor; ancestor = parentElementOrHost(ancestor)) {
    if (ancestor === options.cameraTarget) break;
    const style = getComputedStyle(ancestor);
    if (style.display !== 'contents') {
      axisAligned(ancestor, options.allowRotated);
      const isFrameBoundary = ancestor === options.stage || ancestor === content;
      if (!isFrameBoundary && /(hidden|clip|scroll|auto)/.test(`${style.overflowX} ${style.overflowY}`)) {
        const clip = ancestorClipRect(ancestor);
        if (!within(bounds, clip)) throw new Error('Target is clipped by an ancestor');
      }
    }
    if (ancestor === content) break;
  }
  checkSvgMatrix(element, options.allowRotated);
}

const SMALL_KANA_MAP: Record<string, string> = {
  ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ', ゕ: 'か', ゖ: 'け',
  ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ', ッ: 'ツ', ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ヮ: 'ワ', ヵ: 'カ', ヶ: 'ケ',
  ｧ: 'ｱ', ｨ: 'ｲ', ｩ: 'ｳ', ｪ: 'ｴ', ｫ: 'ｵ', ｯ: 'ﾂ', ｬ: 'ﾔ', ｭ: 'ﾕ', ｮ: 'ﾖ',
};
type CaseMode = 'none' | 'uppercase' | 'lowercase' | 'capitalize';
type ParsedTextTransform = { caseMode: CaseMode; fullWidth: boolean; fullSizeKana: boolean; lang: string | undefined };

function effectiveLang(element: Element): string | undefined {
  for (let el: Element | null = element; el; el = el.parentElement) {
    const lang = el.getAttribute('lang') || el.getAttribute('xml:lang');
    if (lang) return lang;
  }
  return undefined;
}

function parseTextTransform(textTransform: string, element: Element): ParsedTextTransform {
  if (!textTransform || textTransform === 'none') {
    return { caseMode: 'none', fullWidth: false, fullSizeKana: false, lang: undefined };
  }
  const tokens = new Set(textTransform.trim().split(/\s+/));
  const caseMode: CaseMode = tokens.has('uppercase')
    ? 'uppercase'
    : tokens.has('lowercase')
      ? 'lowercase'
      : tokens.has('capitalize')
        ? 'capitalize'
        : 'none';
  const fullWidth = tokens.has('full-width');
  const fullSizeKana = tokens.has('full-size-kana');
  const lang = caseMode !== 'none' ? effectiveLang(element) : undefined;
  return { caseMode, fullWidth, fullSizeKana, lang };
}

function caseString(value: string, mode: 'uppercase' | 'lowercase', lang: string | undefined): string {
  if (mode === 'uppercase') {
    try { return lang ? value.toLocaleUpperCase(lang) : value.toUpperCase(); } catch { return value.toUpperCase(); }
  }
  try { return lang ? value.toLocaleLowerCase(lang) : value.toLowerCase(); } catch { return value.toLowerCase(); }
}

function graphemeSegmenter(lang: string | undefined): Intl.Segmenter {
  try { return new Intl.Segmenter(lang || undefined, { granularity: 'grapheme' }); }
  catch { return new Intl.Segmenter(undefined, { granularity: 'grapheme' }); }
}

function wordStartOffsets(fullRaw: string, lang: string | undefined): Set<number> {
  let segmenter: Intl.Segmenter;
  try { segmenter = new Intl.Segmenter(lang || undefined, { granularity: 'word' }); }
  catch { segmenter = new Intl.Segmenter(undefined, { granularity: 'word' }); }
  const starts = new Set<number>();
  for (const seg of segmenter.segment(fullRaw)) {
    if (seg.isWordLike) starts.add(seg.index);
  }
  return starts;
}

export function extractNormalizedText(root: Element): { text: string; map: DomCharSpan[] } {
  let text = '';
  const map: DomCharSpan[] = [];
  let lastNode: Text | undefined;
  let lastOffset = 0;
  type SourceChar = { node: Text; offset: number; style: ParsedTextTransform };
  let currentRunRaw = '';
  let currentRunMap: SourceChar[] = [];
  function flushRun() {
    if (!currentRunRaw) return;
    const fullRaw = currentRunRaw;
    const sourceMap = currentRunMap;
    currentRunRaw = '';
    currentRunMap = [];
    const casedCache = new Map<string, string>();
    const wordStartsCache = new Map<string, Set<number>>();
    const getCasedFull = (mode: 'uppercase' | 'lowercase', lang: string | undefined) => {
      const key = `${mode}\0${lang ?? ''}`;
      let cached = casedCache.get(key);
      if (cached === undefined) {
        cached = caseString(fullRaw, mode, lang);
        casedCache.set(key, cached);
      }
      return cached;
    };
    const getWordStarts = (lang: string | undefined) => {
      const key = lang ?? '';
      let cached = wordStartsCache.get(key);
      if (!cached) {
        cached = wordStartOffsets(fullRaw, lang);
        wordStartsCache.set(key, cached);
      }
      return cached;
    };
    const casedBoundary = (pos: number, fullCased: string, mode: 'uppercase' | 'lowercase', lang: string | undefined) => {
      if (pos <= 0) return 0;
      if (pos >= fullRaw.length) return fullCased.length;
      if (fullCased.length === fullRaw.length) return pos;
      const probe = fullRaw.slice(0, pos) + (/^\p{L}/u.test(fullRaw.slice(pos)) ? 'a' : ' ');
      return caseString(probe, mode, lang).length - 1;
    };
    for (const g of graphemeSegmenter(sourceMap[0].style.lang).segment(fullRaw)) {
      const gStart = g.index;
      const gEnd = g.index + g.segment.length;
      const startSrc = sourceMap[gStart];
      const endSrc = sourceMap[gEnd - 1];
      const { caseMode, fullWidth, fullSizeKana, lang } = startSrc.style;
      let rendered = g.segment;
      if (caseMode === 'uppercase' || caseMode === 'lowercase') {
        const fullCased = getCasedFull(caseMode, lang);
        rendered = fullCased.slice(casedBoundary(gStart, fullCased, caseMode, lang), casedBoundary(gEnd, fullCased, caseMode, lang));
      } else if (caseMode === 'capitalize' && getWordStarts(lang).has(gStart) && /^\p{L}/u.test(rendered)) {
        const firstCp = rendered.codePointAt(0)!;
        const firstLen = firstCp > 0xFFFF ? 2 : 1;
        rendered = caseString(rendered.slice(0, firstLen), 'uppercase', lang) + rendered.slice(firstLen);
      }
      if (fullSizeKana) {
        let kanaOut = '';
        for (const ch of rendered) kanaOut += SMALL_KANA_MAP[ch] ?? ch;
        rendered = kanaOut;
      }
      if (fullWidth) {
        let fwOut = '';
        for (const ch of rendered) {
          const cp = ch.codePointAt(0)!;
          if (cp === 0x20) fwOut += '\u3000';
          else if (cp >= 0x21 && cp <= 0x7E) fwOut += String.fromCodePoint(cp + 0xFEE0);
          else fwOut += ch;
        }
        rendered = fwOut;
      }
      if (/^\s+$/.test(rendered)) {
        if (text.length > 0) {
          if (text[text.length - 1] !== ' ') {
            text += ' ';
            map.push({ startNode: startSrc.node, startOffset: startSrc.offset, endNode: endSrc.node, endOffset: endSrc.offset + 1 });
          } else {
            const prev = map[map.length - 1];
            prev.endNode = endSrc.node;
            prev.endOffset = endSrc.offset + 1;
          }
        }
      } else {
        for (let u = 0; u < rendered.length; u++) {
          text += rendered[u];
          map.push({ startNode: startSrc.node, startOffset: startSrc.offset, endNode: endSrc.node, endOffset: endSrc.offset + 1 });
        }
      }
    }
  }
  function pushSeparator() {
    flushRun();
    if (lastNode && text.length > 0 && text[text.length - 1] !== ' ') {
      text += ' ';
      map.push({ startNode: lastNode, startOffset: lastOffset, endNode: lastNode, endOffset: lastOffset });
    }
  }
  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      const data = textNode.data;
      if (!data) return;
      const parent = textNode.parentElement;
      if (!parent || !isElementVisible(parent)) return;
      const style = parseTextTransform(computedStyle(parent).textTransform, parent);
      currentRunRaw += data;
      for (let i = 0; i < data.length; i++) {
        currentRunMap.push({ node: textNode, offset: i, style });
      }
      lastNode = textNode;
      lastOffset = data.length;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const upperTag = el.tagName.toUpperCase();
    if (SKIPPED_TEXT_TAGS.has(upperTag)) return;
    if (!isElementVisible(el)) return;
    if (upperTag === 'BR') { pushSeparator(); return; }
    const isSvgTextBlock = el.namespaceURI === 'http://www.w3.org/2000/svg' && (
      upperTag === 'TEXT' ||
      (upperTag === 'TSPAN' && (el.hasAttribute('x') || el.hasAttribute('y') || el.hasAttribute('dy')))
    );
    const style = computedStyle(el);
    const display = style.display;
    const breaksFlow = isSvgTextBlock || (!INLINE_FLOW_DISPLAY.has(display) && !ATOMIC_INLINE_DISPLAY.has(display));
    const atomicPadLeft = ATOMIC_INLINE_DISPLAY.has(display) &&
      (parseFloat(style.marginLeft) + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) > 0.5);
    const atomicPadRight = ATOMIC_INLINE_DISPLAY.has(display) &&
      (parseFloat(style.marginRight) + parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight) > 0.5);
    if (breaksFlow || atomicPadLeft) pushSeparator();
    if (el.shadowRoot) {
      for (let child = el.shadowRoot.firstChild; child; child = child.nextSibling) walk(child);
    }
    for (let child = el.firstChild; child; child = child.nextSibling) walk(child);
    if (breaksFlow || atomicPadRight) pushSeparator();
  }
  walk(root);
  flushRun();
  if (text.endsWith(' ')) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}

function measureTextTarget(
  target: ResolvedTextTarget,
  slide: HTMLElement,
  content: HTMLElement,
  contentRect: Rectangle,
  frameRect: Rectangle,
  options: BoundsOptions,
): { fragments: Rectangle[]; elements: Element[] } {
  if (target.container?.type === 'shape') throw new Error('PowerPoint shape targets are unsupported in browser stages');
  let root: Element = slide;
  if (target.container?.type === 'element') {
    const candidates = queryAllDeep(slide, target.container.selector);
    if (candidates.length !== 1) throw new Error(`Selector ${JSON.stringify(target.container.selector)} matched ${candidates.length} elements in the active audience slide`);
    root = candidates[0];
    if (!isElementVisible(root)) throw new Error('Target container is hidden');
  }
  const needle = target.text.trim().replace(/\s+/g, ' ');
  if (!needle) throw new Error('Text target cannot be empty');
  const { text, map } = extractNormalizedText(root);
  const matches: number[] = [];
  let pos = text.indexOf(needle);
  while (pos >= 0) {
    matches.push(pos);
    pos = text.indexOf(needle, pos + 1);
  }
  if (matches.length === 0) throw new Error(`Text ${JSON.stringify(needle)} was not found in the active audience slide`);
  if (target.occurrence === undefined && matches.length > 1) throw new Error(`Text ${JSON.stringify(needle)} matched ${matches.length} times; specify container or occurrence`);
  const matchPos = matches[(target.occurrence ?? 1) - 1];
  if (matchPos === undefined) throw new Error(`Text ${JSON.stringify(needle)} occurrence ${target.occurrence} does not exist (matched ${matches.length})`);
  let startIdx = matchPos + (target.slice?.start ?? 0);
  let endIdx = matchPos + (target.slice?.end ?? needle.length);
  while (startIdx < endIdx && text[startIdx] === ' ') startIdx++;
  while (endIdx > startIdx && text[endIdx - 1] === ' ') endIdx--;
  if (startIdx >= endIdx || endIdx > map.length) throw new Error(`Text slice for ${JSON.stringify(needle)} is empty or out of bounds`);
  type NodeRun = { node: Text; start: number; end: number; parent: Element };
  const runs: NodeRun[] = [];
  const addNodeSlice = (node: Text, start: number, end: number) => {
    if (start >= end) return;
    const parent = node.parentElement;
    if (!parent) throw new Error('Target text node is detached');
    const prev = runs.at(-1);
    if (prev && prev.node === node && end >= prev.end) {
      prev.end = Math.max(prev.end, end);
    } else {
      runs.push({ node, start, end, parent });
    }
  };
  for (let i = startIdx; i < endIdx; i++) {
    const span = map[i];
    if (span.startNode === span.endNode) {
      addNodeSlice(span.startNode, span.startOffset, span.endOffset);
    } else if (text[i] !== ' ') {
      addNodeSlice(span.startNode, span.startOffset, span.startNode.data.length);
      addNodeSlice(span.endNode, 0, span.endOffset);
    }
  }
  const rawRects: Rectangle[] = [];
  const elements: Element[] = [];
  const seen = new Set<Element>();
  const subRange = document.createRange();
  for (const run of runs) {
    subRange.setStart(run.node, run.start);
    subRange.setEnd(run.node, run.end);
    const rects = [...subRange.getClientRects()]
      .filter(r => r.width > 0.05 && r.height > 0.05)
      .map(rectangle);
    if (rects.length > 0 && !seen.has(run.parent)) {
      seen.add(run.parent);
      elements.push(run.parent);
    }
    for (const rect of rects) {
      checkTextAncestors(run.parent, rect, content, contentRect, options);
      rawRects.push(rect);
    }
  }
  if (rawRects.length === 0) throw new Error(`Text ${JSON.stringify(needle)} has empty rendered bounds`);
  const mergedLines: Rectangle[] = [];
  for (const rect of rawRects) {
    const prev = mergedLines.at(-1);
    if (prev) {
      const overlapY = Math.min(prev.y + prev.height, rect.y + rect.height) - Math.max(prev.y, rect.y);
      if (overlapY > 0.5 * Math.min(prev.height, rect.height)) {
        const left = Math.min(prev.x, rect.x);
        const top = Math.min(prev.y, rect.y);
        const right = Math.max(prev.x + prev.width, rect.x + rect.width);
        const bottom = Math.max(prev.y + prev.height, rect.y + rect.height);
        prev.x = left; prev.y = top; prev.width = right - left; prev.height = bottom - top;
        continue;
      }
    }
    mergedLines.push({ ...rect });
  }
  const fragments = mergedLines.map(rect => ({
    x: (rect.x - frameRect.x) / frameRect.width,
    y: (rect.y - frameRect.y) / frameRect.height,
    width: rect.width / frameRect.width,
    height: rect.height / frameRect.height,
  }));
  return { fragments, elements };
}

export function measureStageRequest(
  host: StageHost,
  request: GeometryRequest,
  position: StagePlaybackPosition,
  activeView?: ViewTransform,
): Measurement {
  if (position.slide !== request.slide || position.visit !== request.visit || position.click !== request.click) {
    throw new Error('Slide visit or reveal state changed');
  }
  const { viewport: content, stage: slide, cameraTarget = slide } = host.getStage(position.index);
  for (let ancestor: Element | null = content; ancestor; ancestor = ancestor.parentElement) axisAligned(ancestor, false);
  for (let ancestor: Element | null = slide; ancestor && ancestor !== content; ancestor = ancestor.parentElement) {
    if (ancestor !== cameraTarget) axisAligned(ancestor, false);
    if (ancestor.getAnimations().some(animation => animation.playState === 'running' || animation.pending)) {
      throw new Error('Slide transition is still active');
    }
  }
  const contentRect = rectangle(content.getBoundingClientRect());
  if (!(contentRect.width > 0 && contentRect.height > 0) || !within(contentRect, { x: 0, y: 0, width: innerWidth, height: innerHeight })) {
    throw new Error('Slide-content rectangle is empty or clipped by the capture viewport');
  }
  const rawSlideRect = rectangle(slide.getBoundingClientRect());
  const cameraTransformed = Boolean(cameraTarget.style.transform);
  const frameRect = cameraTransformed && rawSlideRect.width > 0 && rawSlideRect.height > 0 ? rawSlideRect : contentRect;
  const options: BoundsOptions = {
    allowOffscreen: Boolean(request.allow_offscreen),
    allowRotated: Boolean(request.allow_rotated),
    stage: slide,
    cameraTarget,
    activeView,
  };
  let fragments: Rectangle[];
  let elements: Element[] = [];
  switch (request.target.type) {
    case 'slide':
      fragments = [];
      break;
    case 'region': {
      const target = request.target;
      fragments = [{ x: target.x, y: target.y, width: target.width, height: target.height }];
      break;
    }
    case 'element': {
      const candidates = queryAllDeep(slide, request.target.selector);
      if (candidates.length !== 1) throw new Error(`Selector ${JSON.stringify(request.target.selector)} matched ${candidates.length} elements in the active audience slide`);
      const element = candidates[0];
      const rect = visibleBounds(element, content, options);
      fragments = [{
        x: (rect.x - frameRect.x) / frameRect.width,
        y: (rect.y - frameRect.y) / frameRect.height,
        width: rect.width / frameRect.width,
        height: rect.height / frameRect.height,
      }];
      elements = [element];
      break;
    }
    case 'shape':
      throw new Error('PowerPoint shape targets are unsupported in browser stages');
    case 'role':
      throw new Error('ARIA role targets are supported only on Playwright web app flows');
    case 'text': {
      const measured = measureTextTarget(request.target, slide, content, contentRect, frameRect, options);
      fragments = measured.fragments;
      elements = measured.elements;
      break;
    }
  }
  const slideRect = cameraTransformed ? contentRect : rawSlideRect;
  return {
    fragments,
    content: contentRect,
    slide: slideRect,
    viewport: { width: innerWidth, height: innerHeight },
    elements,
  };
}

const difference = (a: Rectangle, b: Rectangle) => Math.max(...(['x', 'y', 'width', 'height'] as const).map(key => Math.abs(a[key] - b[key])));
const requestId = (request: GeometryRequest) => `${request.scene}\0${request.slide}\0${request.visit}\0${request.click}\0${request.key}\0${request.start_ms}\0${request.end_ms}`;
const requestLabel = (request: GeometryRequest) => request.annotations.length === 1
  ? `Annotation ${request.annotations[0]}`
  : `Annotations ${request.annotations.join(', ')}`;

export function createStageGeometryCollector(
  host: StageHost,
  requests: GeometryRequest[],
  output: AnnotationGeometry[],
  position: () => StagePlaybackPosition,
  elapsed: () => number,
  fail: (message: string) => void,
  activeView?: () => ViewTransform | undefined,
) {
  const active = new Map<string, { request: GeometryRequest; first: Measurement; record: AnnotationGeometry }>();
  let frame = 0;
  let running = true;
  function sample(request: GeometryRequest) {
    try {
      const id = requestId(request);
      const measurement = measureStageRequest(host, request, position(), activeView?.());
      const existing = active.get(id);
      if (!existing) {
        const now = elapsed();
        const { annotations: _annotations, allow_offscreen: _off, allow_rotated: _rot, ...targetWindow } = request;
        const record: AnnotationGeometry = {
          ...targetWindow,
          observed_start_ms: now,
          observed_end_ms: now,
          viewport: measurement.viewport,
          content: measurement.content,
          fragments: measurement.fragments,
          samples: 1,
        };
        output.push(record);
        active.set(id, { request, first: measurement, record });
      } else {
        const first = existing.first;
        const currentView = activeView?.();
        const scaleFactor = currentView ? Math.min(1, Math.max(0.02, currentView.scale)) : 1;
        const tol = currentView ? 2.0 / scaleFactor : 0.5;
        const elementsChanged = measurement.elements.length !== first.elements.length || measurement.elements.some((element, index) => element !== first.elements[index]);
        const fragmentsMoved = measurement.fragments.length !== first.fragments.length || measurement.fragments.some((bounds, index) => {
          const reference = first.fragments[index];
          const delta = [
            (bounds.x - reference.x) * first.content.width,
            (bounds.y - reference.y) * first.content.height,
            (bounds.width - reference.width) * first.content.width,
            (bounds.height - reference.height) * first.content.height,
          ];
          return Math.max(...delta.map(Math.abs)) > tol;
        });
        if (
          elementsChanged ||
          measurement.viewport.width !== first.viewport.width ||
          measurement.viewport.height !== first.viewport.height ||
          difference(measurement.content, first.content) > 0.5 ||
          difference(measurement.slide, first.slide) > tol ||
          fragmentsMoved
        ) {
          throw new Error('Target or slide layout moved during the annotation interval');
        }
        existing.record.samples++;
        existing.record.observed_end_ms = elapsed();
      }
    } catch (error) {
      throw new Error(`${requestLabel(request)} (${request.key}, ${request.slide}, visit ${request.visit}, click ${request.click}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  function tick() {
    if (!running) return;
    try { for (const { request } of active.values()) sample(request); }
    catch (error) { fail(String(error)); stop(); return; }
    frame = requestAnimationFrame(tick);
  }
  function stop() { running = false; cancelAnimationFrame(frame); active.clear(); }
  frame = requestAnimationFrame(tick);
  return {
    start(request: GeometryRequest) { sample(request); },
    end(request: GeometryRequest) { sample(request); active.delete(requestId(request)); },
    stop,
    complete() {
      if (output.length !== requests.length || active.size) throw new Error('Annotation geometry collection did not complete');
    },
  };
}

export function applyStageCamera(stage: StageElements, view: ViewTransform | undefined) {
  const target = stage.cameraTarget ?? stage.stage;
  if (!view || !(view.content.width > 0 && view.content.height > 0)) {
    if (target.style.transform) target.style.transform = '';
    if (target.style.transformOrigin) target.style.transformOrigin = '';
    if (target.style.overflow) target.style.overflow = '';
    return;
  }
  const viewportStyle = getComputedStyle(stage.viewport);
  const localW = parseFloat(viewportStyle.width) || stage.viewport.clientWidth || view.content.width;
  const localH = parseFloat(viewportStyle.height) || stage.viewport.clientHeight || view.content.height;
  const nx = (view.source.x - view.content.x) / view.content.width;
  const ny = (view.source.y - view.content.y) / view.content.height;
  const tx = -nx * localW * view.scale;
  const ty = -ny * localH * view.scale;
  target.style.transformOrigin = '0 0';
  target.style.transform = `translate(${tx}px, ${ty}px) scale(${view.scale})`;
  target.style.overflow = 'visible';
}

export function inspectStageTargets(host: StageHost, index: number) {
  const { viewport: content, stage: slide, cameraTarget = slide } = host.getStage(index);
  const targets = new Map<string, string>();
  const options: BoundsOptions = {
    allowOffscreen: true,
    allowRotated: true,
    stage: slide,
    cameraTarget,
    activeView: undefined,
  };
  for (const element of allElementsDeep(slide)) {
    const upperTag = element.tagName.toUpperCase();
    if (element instanceof SVGElement && SKIPPED_INSPECT_SVG_TAGS.has(upperTag)) continue;
    const selectors: string[] = [];
    if (element.id) selectors.push(`#${CSS.escape(element.id)}`);
    for (const attr of PREFERRED_DATA_ATTRS) {
      if (element.hasAttribute(attr)) {
        selectors.push(`[${attr}=${JSON.stringify(element.getAttribute(attr))}]`);
      }
    }
    for (const attr of element.attributes) {
      if (
        attr.name.startsWith('data-') &&
        !PREFERRED_DATA_ATTRS.includes(attr.name) &&
        !attr.name.startsWith('data-v-') &&
        !attr.name.startsWith('data-slidev-') &&
        attr.value
      ) {
        selectors.push(`[${attr.name}=${JSON.stringify(attr.value)}]`);
      }
    }
    if (/^(H[1-6]|P|IMG|VIDEO|TABLE|SVG)$/.test(upperTag)) selectors.push(element.tagName.toLowerCase());
    if (!(element instanceof SVGElement) || upperTag === 'G' || upperTag === 'TEXT') {
      for (const name of element.classList) {
        if (!name.startsWith('slidev-') && !name.startsWith('v-')) {
          selectors.push(`${element.tagName.toLowerCase()}.${CSS.escape(name)}`);
        }
      }
    }
    for (const selector of selectors) {
      if (queryAllDeep(slide, selector).length !== 1) continue;
      try { visibleBounds(element, content, options); } catch { continue; }
      const description = `${element.tagName.toLowerCase()} ${(element.getAttribute('alt') || element.getAttribute('aria-label') || element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120)}`.trim();
      targets.set(selector, description);
      break;
    }
  }
  return [...targets].map(([identity, description]) => ({ identity, description }));
}

export function measureHtmlDeckRequests(
  doc: Document,
  adapter: 'slidev' | 'reveal' | 'marp',
  index: number,
  bundleViewport: { width: number; height: number },
  requests: GeometryRequest[],
): AnnotationGeometry[] {
  const win = doc.defaultView;
  const vw = win?.innerWidth || doc.documentElement?.clientWidth || bundleViewport.width;
  const vh = win?.innerHeight || doc.documentElement?.clientHeight || bundleViewport.height;
  if (vw <= 0 || vh <= 0 || !doc.body) return [];

  let activeSlide: Element = doc.body;
  let frameLeft = 0;
  let frameTop = 0;
  let frameWidth = vw;
  let frameHeight = vh;

  if (adapter === 'slidev') {
    const slidevContent = doc.querySelector<HTMLElement>('#slide-container > #slide-content');
    activeSlide =
      slidevContent?.querySelector<HTMLElement>(`#slideshow > .slidev-page[data-slidev-no="${index}"]`)
      ?? doc.querySelector<HTMLElement>(`.slidev-page-${index}.slidev-layout, .slidev-page-${index} .slidev-layout, .slidev-page-${index}`)
      ?? doc.body;
    if (slidevContent) {
      const cr = slidevContent.getBoundingClientRect();
      if (cr.width > 0 && cr.height > 0) {
        frameLeft = cr.left;
        frameTop = cr.top;
        frameWidth = cr.width;
        frameHeight = cr.height;
      }
    }
  } else if (adapter === 'marp') {
    activeSlide = doc.querySelector('.marpit > svg[data-marpit-svg].sv-active, .marpit > section.sv-active') ?? doc.body;
  } else {
    activeSlide = doc.querySelector('.reveal .slides section.present:not(.stack)') ?? doc.body;
  }

  const contentRect: Rectangle = {
    x: (frameLeft / vw) * bundleViewport.width,
    y: (frameTop / vh) * bundleViewport.height,
    width: (frameWidth / vw) * bundleViewport.width,
    height: (frameHeight / vh) * bundleViewport.height,
  };
  const toNorm = (rect: DOMRect): Rectangle => ({
    x: (rect.left - frameLeft) / frameWidth,
    y: (rect.top - frameTop) / frameHeight,
    width: rect.width / frameWidth,
    height: rect.height / frameHeight,
  });

  const results: AnnotationGeometry[] = [];
  for (const req of requests) {
    const t = req.target as Record<string, any>;
    const fragments: Rectangle[] = [];
    if (t.type === 'slide') {
      fragments.push({ x: 0, y: 0, width: 1, height: 1 });
    } else if (t.type === 'region') {
      fragments.push({ x: t.x, y: t.y, width: t.width, height: t.height });
    } else if (t.type === 'element') {
      try {
        const matches = queryAllDeep(activeSlide, t.selector);
        const el = matches[(t.occurrence ?? 1) - 1] ?? matches[0];
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) fragments.push(toNorm(r));
        }
      } catch {}
    } else if (t.type === 'text') {
      const containerSelector = typeof t.container === 'string'
        ? t.container
        : (t.container?.type === 'element' ? t.container.selector : '');
      const containerOccurrence = typeof t.container === 'object' && t.container?.type === 'element'
        ? (t.container.occurrence ?? 1)
        : 1;
      let root: Element = activeSlide;
      if (containerSelector) {
        try {
          const containerMatches = queryAllDeep(activeSlide, containerSelector);
          root = containerMatches[containerOccurrence - 1] ?? containerMatches[0] ?? activeSlide;
        } catch {
          root = activeSlide;
        }
      }
      const needle = String(t.text || '').trim().replace(/\s+/g, ' ');
      if (needle) {
        const { text: norm, map } = extractNormalizedText(root);
        const matches: number[] = [];
        let pos = norm.indexOf(needle);
        while (pos >= 0) {
          matches.push(pos);
          pos = norm.indexOf(needle, pos + 1);
        }
        const matchPos = matches[(t.occurrence ?? 1) - 1];
        if (matchPos !== undefined) {
          let startIdx = matchPos + (t.slice?.start ?? 0);
          let endIdx = matchPos + (t.slice?.end ?? needle.length);
          while (startIdx < endIdx && norm[startIdx] === ' ') startIdx++;
          while (endIdx > startIdx && norm[endIdx - 1] === ' ') endIdx--;
          if (startIdx < endIdx && endIdx <= map.length) {
            const runs: Array<{ node: Text; start: number; end: number }> = [];
            const addNodeSlice = (node: Text, start: number, end: number) => {
              if (start >= end) return;
              const prev = runs[runs.length - 1];
              if (prev && prev.node === node && end >= prev.end) prev.end = Math.max(prev.end, end);
              else runs.push({ node, start, end });
            };
            for (let i = startIdx; i < endIdx; i++) {
              const span = map[i];
              if (span.startNode === span.endNode) {
                addNodeSlice(span.startNode, span.startOffset, span.endOffset);
              } else if (norm[i] !== ' ') {
                addNodeSlice(span.startNode, span.startOffset, span.startNode.data.length);
                addNodeSlice(span.endNode, 0, span.endOffset);
              }
            }
            const range = doc.createRange();
            for (const run of runs) {
              range.setStart(run.node, run.start);
              range.setEnd(run.node, run.end);
              for (const r of Array.from(range.getClientRects())) {
                if (r.width > 0 && r.height > 0) fragments.push(toNorm(r));
              }
            }
          }
        }
      }
    }
    if (fragments.length) {
      results.push({
        key: req.key,
        target: req.target,
        scene: req.scene,
        slide: req.slide,
        visit: req.visit,
        click: req.click,
        start_ms: req.start_ms,
        end_ms: req.end_ms,
        observed_start_ms: req.start_ms,
        observed_end_ms: req.end_ms,
        viewport: bundleViewport,
        content: contentRect,
        fragments,
        samples: 1,
      });
    }
  }
  return results;
}
