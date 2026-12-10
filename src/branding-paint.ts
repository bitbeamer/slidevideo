import type {
  AnnotationGeometry,
  BrandingCorner,
  BrandingFont,
  BrandingMode,
  CardSpec,
  Rectangle,
  ResolvedBranding,
  ResolvedBrandingScene,
  Viewport,
} from './contracts.js';

export const DEFAULT_BRANDING_MODE: BrandingMode = 'corner';
export const DEFAULT_BRANDING_POSITION: BrandingCorner = 'top-left';
export const DEFAULT_BRANDING_ACCENT = '#38bdf8';
export const DEFAULT_BRANDING_BACKGROUND = '#0f172a';
export const DEFAULT_BRANDING_FONT: BrandingFont = 'sans';
export const DEFAULT_BRANDING_OPACITY = 1;
export const DEFAULT_BRANDING_FRAME_RADIUS = 0.016;
export const DEFAULT_BRANDING_FRAME_PADDING = 0.045;

export type BrandingLogoSource = {
  width: number;
  height: number;
};

export interface BrandingCanvas2D<ImageLike extends BrandingLogoSource = never> {
  save(): void;
  restore(): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  fill(): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  drawImage(image: ImageLike, dx: number, dy: number, dw: number, dh: number): void;
  measureText(text: string): { width: number };
  fillStyle: string | unknown;
  strokeStyle: string | unknown;
  lineWidth: number;
  font: string;
  textAlign: 'left' | 'right' | 'center' | 'start' | 'end';
  textBaseline: 'top' | 'hanging' | 'middle' | 'alphabetic' | 'ideographic' | 'bottom';
  globalAlpha: number;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
}

export type StageLayout = {
  framed: boolean;
  content: Rectangle;
  radiusPx: number;
  chromeBar?: Rectangle;
};

export function brandingFontFamily(font: BrandingFont): string {
  switch (font) {
    case 'mono': return 'SlideVideoMono';
    case 'serif': return 'SlideVideoSerif';
    default: return 'SlideVideoSans';
  }
}

export function brandingFontCss(font: BrandingFont, weight: number, sizePx: number): string {
  const style = font === 'serif' ? 'italic ' : '';
  return `${style}${weight} ${Math.max(1, Math.round(sizePx))}px ${brandingFontFamily(font)}`;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  return [
    Number.parseInt(clean.slice(0, 2), 16) || 0,
    Number.parseInt(clean.slice(2, 4), 16) || 0,
    Number.parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export function hexWithAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHexRgb(hex);
  const clamped = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clamped.toFixed(4)})`;
}

export function contrastTextColor(hexBackground: string): string {
  const [r, g, b] = parseHexRgb(hexBackground).map(channel => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.36 ? '#0f172a' : '#f8fafc';
}

export function brandingAtTime(branding: ResolvedBranding | undefined, timeMs: number): ResolvedBrandingScene | undefined {
  if (!branding?.scenes.length) return undefined;
  for (let i = branding.scenes.length - 1; i >= 0; i--) {
    const entry = branding.scenes[i];
    if (timeMs >= entry.start_ms && timeMs < entry.end_ms) return entry;
  }
  const last = branding.scenes.at(-1);
  if (last && timeMs >= last.start_ms) return last;
  return branding.scenes[0];
}

export function brandingForScene(branding: ResolvedBranding | undefined, sceneId: string): ResolvedBrandingScene | undefined {
  return branding?.scenes.find(entry => entry.scene === sceneId);
}

export function computeStageLayout(viewport: Viewport, scene: ResolvedBrandingScene | undefined): StageLayout {
  if (!scene || !scene.visible || scene.mode !== 'frame') {
    return {
      framed: false,
      content: { x: 0, y: 0, width: viewport.width, height: viewport.height },
      radiusPx: 0,
    };
  }
  const padX = Math.round(viewport.width * scene.frame_padding);
  const padBottom = Math.round(viewport.height * scene.frame_padding);
  const topBarHeight = Math.round(viewport.height * 0.072);
  const padTop = topBarHeight + Math.round(viewport.height * 0.018);
  const availW = Math.max(2, viewport.width - padX * 2);
  const availH = Math.max(2, viewport.height - padTop - padBottom);
  const scale = Math.min(availW / viewport.width, availH / viewport.height);
  const width = Math.max(2, Math.round(viewport.width * scale));
  const height = Math.max(2, Math.round(viewport.height * scale));
  const x = Math.round((viewport.width - width) / 2);
  const y = Math.round(padTop + (availH - height) / 2);
  const radiusPx = Math.round(Math.min(viewport.width, viewport.height) * scene.frame_radius);
  const barTop = Math.round(viewport.height * 0.016);
  return {
    framed: true,
    content: { x, y, width, height },
    radiusPx,
    chromeBar: {
      x,
      y: barTop,
      width,
      height: Math.max(16, topBarHeight - barTop),
    },
  };
}

export function remapGeometryForStage(geometry: AnnotationGeometry, viewport: Viewport, content: Rectangle): AnnotationGeometry {
  const sx = content.width / Math.max(1, geometry.viewport.width);
  const sy = content.height / Math.max(1, geometry.viewport.height);
  return {
    ...geometry,
    viewport: { width: viewport.width, height: viewport.height },
    content: {
      x: content.x + geometry.content.x * sx,
      y: content.y + geometry.content.y * sy,
      width: geometry.content.width * sx,
      height: geometry.content.height * sy,
    },
  };
}

export function traceRoundedRect(ctx: BrandingCanvas2D, rect: Rectangle, radius: number): void {
  const r = Math.max(0, Math.min(radius, rect.width / 2, rect.height / 2));
  const { x, y, width: w, height: h } = rect;
  ctx.beginPath();
  if (r <= 0.5) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function paintStageBackdrop(
  ctx: BrandingCanvas2D,
  viewport: Viewport,
  layout: StageLayout,
  scene: ResolvedBrandingScene,
): void {
  ctx.save();
  ctx.fillStyle = scene.background;
  ctx.fillRect(0, 0, viewport.width, viewport.height);

  // Subtle top accent wash so the stage backdrop has depth without distracting from content
  ctx.fillStyle = hexWithAlpha(scene.accent, 0.08);
  ctx.fillRect(0, 0, viewport.width, Math.round(viewport.height * 0.006));

  if (layout.framed) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
    ctx.shadowBlur = Math.round(Math.min(viewport.width, viewport.height) * 0.032);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.round(viewport.height * 0.012);
    traceRoundedRect(ctx, layout.content, layout.radiusPx);
    ctx.fillStyle = '#000000';
    ctx.fill();
    ctx.restore();

    traceRoundedRect(ctx, layout.content, layout.radiusPx);
    ctx.strokeStyle = hexWithAlpha(scene.text, 0.14);
    ctx.lineWidth = Math.max(1, Math.round(viewport.height * 0.0018));
    ctx.stroke();
  }
  ctx.restore();
}

function fitLogoSize(logo: BrandingLogoSource, maxW: number, maxH: number): { width: number; height: number } {
  const scale = Math.min(maxW / Math.max(1, logo.width), maxH / Math.max(1, logo.height));
  return {
    width: Math.max(1, logo.width * scale),
    height: Math.max(1, logo.height * scale),
  };
}

function wrapTextLines(
  text: string,
  maxWidth: number,
  fontCss: string,
  measureText: (font: string, value: string) => number,
  maxLines: number,
): string[] {
  const paragraphs = text.replace(/\r\n?/g, '\n').split('\n');
  const lines: string[] = [];
  for (let p = 0; p < paragraphs.length; p++) {
    const words = paragraphs[p].trim().split(/\s+/).filter(Boolean);
    if (!words.length) continue;
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
      const candidate = `${current} ${words[i]}`;
      if (measureText(fontCss, candidate) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(truncateText(current, maxWidth, fontCss, measureText));
        current = words[i];
        if (lines.length >= maxLines - 1) {
          const rest = words.slice(i).join(' ');
          const hasMoreParagraphs = paragraphs.slice(p + 1).some(item => item.trim().length > 0);
          const finalSource = hasMoreParagraphs ? `${rest} ...` : rest;
          lines.push(truncateText(finalSource, maxWidth, fontCss, measureText));
          return lines.slice(0, maxLines);
        }
      }
    }
    const hasMoreParagraphs = paragraphs.slice(p + 1).some(item => item.trim().length > 0);
    const isFinalLine = lines.length === maxLines - 1;
    const finalText = isFinalLine && hasMoreParagraphs ? `${current} ...` : current;
    lines.push(truncateText(finalText, maxWidth, fontCss, measureText));
    if (lines.length >= maxLines) return lines.slice(0, maxLines);
  }
  return lines.length ? lines : [truncateText(text.trim(), maxWidth, fontCss, measureText)];
}

function truncateText(
  text: string,
  maxWidth: number,
  fontCss: string,
  measureText: (font: string, value: string) => number,
): string {
  if (maxWidth <= 0) return '';
  if (measureText(fontCss, text) <= maxWidth) return text;
  const ellipsis = '...';
  let end = text.length;
  while (end > 1 && measureText(fontCss, `${text.slice(0, end).trimEnd()}${ellipsis}`) > maxWidth) {
    end--;
  }
  return `${text.slice(0, end).trimEnd()}${ellipsis}`;
}

function clampRectToViewport(rect: Rectangle, viewport: Viewport, pad = 0): Rectangle | undefined {
  const x0 = Math.max(0, Math.floor(rect.x - pad));
  const y0 = Math.max(0, Math.floor(rect.y - pad));
  const x1 = Math.min(viewport.width, Math.ceil(rect.x + rect.width + pad));
  const y1 = Math.min(viewport.height, Math.ceil(rect.y + rect.height + pad));
  if (x1 <= x0 || y1 <= y0) return undefined;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function paintBrandingChrome<ImageLike extends BrandingLogoSource = never>(
  ctx: BrandingCanvas2D<NoInfer<ImageLike>>,
  viewport: Viewport,
  scene: ResolvedBrandingScene | undefined,
  logo: ImageLike | undefined,
  measureText?: (font: string, text: string) => number,
): Rectangle | undefined {
  if (!scene || !scene.visible) return undefined;
  const measure = measureText ?? ((font: string, value: string) => {
    ctx.font = font;
    return ctx.measureText(value).width;
  });
  const primaryText = scene.title ?? '';
  const secondaryText = scene.scene_title ?? scene.subtitle ?? '';
  const hasAnything = Boolean(logo || primaryText || secondaryText);
  if (!hasAnything) return undefined;

  ctx.save();
  ctx.globalAlpha = scene.opacity;

  if (scene.mode === 'corner') {
    const marginX = Math.round(viewport.width * 0.022);
    const marginY = Math.round(viewport.height * 0.024);
    const padX = Math.round(viewport.height * 0.016);
    const padY = Math.round(viewport.height * 0.011);
    const gap = Math.round(viewport.height * 0.012);
    const titleSize = Math.max(12, Math.round(viewport.height * 0.02));
    const subSize = Math.max(10, Math.round(viewport.height * 0.016));
    const titleFont = brandingFontCss(scene.font, 700, titleSize);
    const subFont = brandingFontCss(scene.font, 500, subSize);
    const maxPillWidth = Math.round(viewport.width * 0.44);
    const logoSize = logo ? fitLogoSize(logo, Math.round(viewport.height * 0.06), Math.round(viewport.height * 0.032)) : undefined;
    const textAvail = maxPillWidth - padX * 2 - (logoSize ? logoSize.width + gap : 0);
    const drawnTitle = primaryText ? truncateText(primaryText, textAvail, titleFont, measure) : '';
    const titleW = drawnTitle ? measure(titleFont, drawnTitle) : 0;
    const sepW = drawnTitle && secondaryText ? Math.round(viewport.height * 0.018) : 0;
    const drawnSub = secondaryText ? truncateText(secondaryText, Math.max(0, textAvail - titleW - sepW), subFont, measure) : '';
    const subW = drawnSub ? measure(subFont, drawnSub) : 0;
    const contentW = (logoSize ? logoSize.width : 0)
      + (logoSize && (drawnTitle || drawnSub) ? gap : 0)
      + titleW
      + (drawnTitle && drawnSub ? sepW : 0)
      + subW;
    const contentH = Math.max(logoSize?.height ?? 0, titleSize * 1.15);
    const pillW = Math.round(contentW + padX * 2);
    const pillH = Math.round(contentH + padY * 2);
    const pillX = scene.position.endsWith('right') ? viewport.width - marginX - pillW : marginX;
    const pillY = scene.position.startsWith('bottom') ? viewport.height - marginY - pillH : marginY;
    const pillRect = { x: pillX, y: pillY, width: pillW, height: pillH };

    traceRoundedRect(ctx, pillRect, Math.round(pillH * 0.3));
    ctx.fillStyle = hexWithAlpha(scene.background, 0.84);
    ctx.fill();
    ctx.strokeStyle = hexWithAlpha(scene.text, 0.14);
    ctx.lineWidth = Math.max(1, Math.round(viewport.height * 0.0014));
    ctx.stroke();

    let cursorX = pillX + padX;
    const centerY = pillY + pillH / 2;
    if (logo && logoSize) {
      ctx.drawImage(logo, cursorX, centerY - logoSize.height / 2, logoSize.width, logoSize.height);
      cursorX += logoSize.width + gap;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (drawnTitle) {
      ctx.font = titleFont;
      ctx.fillStyle = scene.text;
      ctx.fillText(drawnTitle, cursorX, centerY + 1);
      cursorX += titleW;
    }
    if (drawnTitle && drawnSub) {
      ctx.beginPath();
      ctx.arc(cursorX + sepW / 2, centerY, Math.max(2, Math.round(viewport.height * 0.003)), 0, Math.PI * 2);
      ctx.fillStyle = scene.accent;
      ctx.fill();
      cursorX += sepW;
    }
    if (drawnSub) {
      ctx.font = subFont;
      ctx.fillStyle = hexWithAlpha(scene.text, 0.78);
      ctx.fillText(drawnSub, cursorX, centerY + 1);
    }
    ctx.restore();
    return clampRectToViewport(pillRect, viewport, Math.max(2, Math.round(viewport.height * 0.002)));
  }

  if (scene.mode === 'split') {
    const marginX = Math.round(viewport.width * 0.02);
    const marginY = Math.round(viewport.height * 0.022);
    const padX = Math.round(viewport.height * 0.015);
    const padY = Math.round(viewport.height * 0.009);
    const gap = Math.round(viewport.height * 0.01);
    const badgeSize = Math.max(11, Math.round(viewport.height * 0.017));
    const badgeFont = brandingFontCss(scene.font, 600, badgeSize);
    let maxH = 0;

    if (logo) {
      const logoSize = fitLogoSize(logo, Math.round(viewport.height * 0.064), Math.round(viewport.height * 0.032));
      const leftW = Math.round(logoSize.width + padX * 1.4);
      const leftH = Math.round(logoSize.height + padY * 1.6);
      maxH = Math.max(maxH, leftH);
      const leftRect = { x: marginX, y: marginY, width: leftW, height: leftH };
      traceRoundedRect(ctx, leftRect, Math.round(leftH * 0.32));
      ctx.fillStyle = hexWithAlpha(scene.background, 0.8);
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(scene.accent, 0.35);
      ctx.lineWidth = Math.max(1, Math.round(viewport.height * 0.0014));
      ctx.stroke();
      ctx.drawImage(
        logo,
        leftRect.x + (leftRect.width - logoSize.width) / 2,
        leftRect.y + (leftRect.height - logoSize.height) / 2,
        logoSize.width,
        logoSize.height,
      );
    }

    const topicText = scene.scene_title ?? scene.subtitle ?? primaryText;
    if (topicText) {
      const maxBadgeW = Math.round(viewport.width * 0.38);
      const dotR = Math.max(2.5, Math.round(viewport.height * 0.0034));
      const textAvail = maxBadgeW - padX * 2 - dotR * 2 - gap;
      const drawn = truncateText(topicText, textAvail, badgeFont, measure);
      const textW = measure(badgeFont, drawn);
      const rightW = Math.round(padX * 2 + dotR * 2 + gap + textW);
      const rightH = Math.round(badgeSize * 1.25 + padY * 2);
      maxH = Math.max(maxH, rightH);
      const rightRect = { x: viewport.width - marginX - rightW, y: marginY, width: rightW, height: rightH };
      traceRoundedRect(ctx, rightRect, Math.round(rightH * 0.5));
      ctx.fillStyle = hexWithAlpha(scene.background, 0.82);
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(scene.accent, 0.45);
      ctx.lineWidth = Math.max(1, Math.round(viewport.height * 0.0014));
      ctx.stroke();
      const centerY = rightRect.y + rightRect.height / 2;
      ctx.beginPath();
      ctx.arc(rightRect.x + padX + dotR, centerY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = scene.accent;
      ctx.fill();
      ctx.font = badgeFont;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = scene.text;
      ctx.fillText(drawn, rightRect.x + padX + dotR * 2 + gap, centerY + 1);
    }
    ctx.restore();
    return maxH > 0
      ? clampRectToViewport({ x: marginX, y: marginY, width: viewport.width - marginX * 2, height: maxH }, viewport, Math.max(2, Math.round(viewport.height * 0.002)))
      : undefined;
  }

  if (scene.mode === 'header' || scene.mode === 'footer') {
    const isHeader = scene.mode === 'header';
    const barH = Math.round(viewport.height * (isHeader ? 0.066 : 0.06));
    const barY = isHeader ? 0 : viewport.height - barH;
    const padX = Math.round(viewport.width * 0.026);
    const rightSafePad = isHeader ? padX : Math.round(viewport.width * 0.14);
    const gap = Math.round(viewport.height * 0.014);
    const titleSize = Math.max(13, Math.round(viewport.height * 0.022));
    const subSize = Math.max(11, Math.round(viewport.height * 0.018));
    const titleFont = brandingFontCss(scene.font, 700, titleSize);
    const subFont = brandingFontCss(scene.font, 500, subSize);

    ctx.fillStyle = hexWithAlpha(scene.background, 0.9);
    ctx.fillRect(0, barY, viewport.width, barH);
    const accentH = Math.max(2, Math.round(viewport.height * 0.0028));
    ctx.fillStyle = scene.accent;
    ctx.fillRect(0, isHeader ? barY + barH - accentH : barY, viewport.width, accentH);

    const centerY = barY + barH / 2;
    let leftX = padX;
    if (logo) {
      const logoSize = fitLogoSize(logo, Math.round(viewport.height * 0.09), Math.round(barH * 0.56));
      ctx.drawImage(logo, leftX, centerY - logoSize.height / 2, logoSize.width, logoSize.height);
      leftX += logoSize.width + gap;
    }
    ctx.textBaseline = 'middle';
    if (primaryText) {
      ctx.font = titleFont;
      ctx.textAlign = 'left';
      ctx.fillStyle = scene.text;
      const maxLeftW = Math.round(viewport.width * 0.48);
      ctx.fillText(truncateText(primaryText, maxLeftW, titleFont, measure), leftX, centerY + 1);
    }
    if (secondaryText) {
      ctx.font = subFont;
      ctx.textAlign = 'right';
      ctx.fillStyle = hexWithAlpha(scene.text, 0.8);
      const maxRightW = Math.round(viewport.width * 0.36);
      const text = truncateText(secondaryText, maxRightW, subFont, measure);
      const rightX = viewport.width - rightSafePad;
      const textW = measure(subFont, text);
      ctx.beginPath();
      ctx.arc(rightX - textW - Math.round(viewport.height * 0.012), centerY, Math.max(2.5, Math.round(viewport.height * 0.0035)), 0, Math.PI * 2);
      ctx.fillStyle = scene.accent;
      ctx.fill();
      ctx.fillStyle = hexWithAlpha(scene.text, 0.86);
      ctx.fillText(text, rightX, centerY + 1);
    }
    ctx.restore();
    return clampRectToViewport({ x: 0, y: barY, width: viewport.width, height: barH }, viewport);
  }

  // mode === 'frame'
  const layout = computeStageLayout(viewport, scene);
  const bar = layout.chromeBar;
  if (bar) {
    const centerY = bar.y + bar.height / 2;
    const gap = Math.round(viewport.height * 0.014);
    const titleSize = Math.max(13, Math.round(viewport.height * 0.022));
    const subSize = Math.max(11, Math.round(viewport.height * 0.018));
    const titleFont = brandingFontCss(scene.font, 700, titleSize);
    const subFont = brandingFontCss(scene.font, 500, subSize);

    let leftX = bar.x;
    if (logo) {
      const logoSize = fitLogoSize(logo, Math.round(viewport.height * 0.095), Math.round(bar.height * 0.68));
      ctx.drawImage(logo, leftX, centerY - logoSize.height / 2, logoSize.width, logoSize.height);
      leftX += logoSize.width + gap;
    }
    ctx.textBaseline = 'middle';
    if (primaryText) {
      ctx.font = titleFont;
      ctx.textAlign = 'left';
      ctx.fillStyle = scene.text;
      ctx.fillText(truncateText(primaryText, Math.round(bar.width * 0.52), titleFont, measure), leftX, centerY + 1);
    }
    if (secondaryText) {
      ctx.font = subFont;
      const text = truncateText(secondaryText, Math.round(bar.width * 0.38), subFont, measure);
      const textW = measure(subFont, text);
      const pillPadX = Math.round(viewport.height * 0.014);
      const pillH = Math.round(subSize * 1.75);
      const pillW = Math.round(textW + pillPadX * 2);
      const pillRect = {
        x: bar.x + bar.width - pillW,
        y: Math.round(centerY - pillH / 2),
        width: pillW,
        height: pillH,
      };
      traceRoundedRect(ctx, pillRect, Math.round(pillH / 2));
      ctx.fillStyle = hexWithAlpha(scene.accent, 0.16);
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(scene.accent, 0.45);
      ctx.lineWidth = Math.max(1, Math.round(viewport.height * 0.0014));
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = scene.text;
      ctx.fillText(text, pillRect.x + pillRect.width / 2, centerY + 1);
    }
  }
  ctx.restore();
  return bar ? clampRectToViewport(bar, viewport, 2) : undefined;
}

export function paintCard<ImageLike extends BrandingLogoSource = never>(
  ctx: BrandingCanvas2D<NoInfer<ImageLike>>,
  viewport: Viewport,
  card: CardSpec,
  branding: ResolvedBranding | undefined,
  logo: ImageLike | undefined,
  measureText?: (font: string, text: string) => number,
): void {
  const measure = measureText ?? ((font: string, value: string) => {
    ctx.font = font;
    return ctx.measureText(value).width;
  });
  const bg = card.background ?? branding?.background ?? DEFAULT_BRANDING_BACKGROUND;
  const accent = card.accent ?? branding?.accent ?? DEFAULT_BRANDING_ACCENT;
  const text = card.text ?? (card.background ? contrastTextColor(bg) : (branding?.text ?? contrastTextColor(bg)));
  const font = card.font ?? branding?.font ?? DEFAULT_BRANDING_FONT;
  const { width: w, height: h } = viewport;

  ctx.save();
  // Base background
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle geometric accent framing
  ctx.fillStyle = hexWithAlpha(accent, 0.09);
  ctx.fillRect(0, 0, w, Math.max(4, Math.round(h * 0.008)));
  const insetMargin = Math.round(Math.min(w, h) * 0.045);
  traceRoundedRect(
    ctx,
    { x: insetMargin, y: insetMargin, width: w - insetMargin * 2, height: h - insetMargin * 2 },
    Math.round(Math.min(w, h) * 0.02),
  );
  ctx.strokeStyle = hexWithAlpha(text, 0.09);
  ctx.lineWidth = Math.max(1, Math.round(h * 0.0016));
  ctx.stroke();

  if (card.layout === 'section') {
    const leftX = Math.round(w * 0.11);
    const maxTextW = Math.round(w * 0.76);
    const barW = Math.max(4, Math.round(w * 0.0055));

    if (logo) {
      const logoSize = fitLogoSize(logo, Math.round(w * 0.14), Math.round(h * 0.06));
      ctx.drawImage(logo, leftX, Math.round(h * 0.11), logoSize.width, logoSize.height);
    }

    const badgeSize = Math.max(13, Math.round(h * 0.024));
    const badgeFont = brandingFontCss(font, 700, badgeSize);
    const titleSize = Math.max(28, Math.round(h * 0.068));
    const titleFont = brandingFontCss(font, 700, titleSize);
    const subSize = Math.max(16, Math.round(h * 0.032));
    const subFont = brandingFontCss(font, 400, subSize);

    const titleLines = wrapTextLines(card.title, maxTextW, titleFont, measure, 3);
    const subLines = card.subtitle ? wrapTextLines(card.subtitle, maxTextW, subFont, measure, 3) : [];
    const titleLineH = Math.round(titleSize * 1.18);
    const subLineH = Math.round(subSize * 1.42);
    const badgeH = card.badge ? Math.round(badgeSize * 1.9) : 0;
    const badgeGap = card.badge ? Math.round(h * 0.028) : 0;
    const subGap = subLines.length ? Math.round(h * 0.026) : 0;
    const totalH = badgeH + badgeGap + titleLines.length * titleLineH + subGap + subLines.length * subLineH;
    let cursorY = Math.round((h - totalH) / 2);

    // Left vertical accent bar spanning the section block
    const barRect = { x: leftX - Math.round(w * 0.028), y: cursorY, width: barW, height: totalH };
    traceRoundedRect(ctx, barRect, barW / 2);
    ctx.fillStyle = accent;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (card.badge) {
      const badgePadX = Math.round(h * 0.016);
      const badgeMaxTextW = Math.max(1, maxTextW - badgePadX * 2);
      const badgeText = truncateText(card.badge, badgeMaxTextW, badgeFont, measure);
      const badgeW = Math.min(maxTextW, Math.round(measure(badgeFont, badgeText) + badgePadX * 2));
      const pillRect = { x: leftX, y: cursorY, width: badgeW, height: badgeH };
      traceRoundedRect(ctx, pillRect, Math.round(badgeH / 2));
      ctx.fillStyle = hexWithAlpha(accent, 0.16);
      ctx.fill();
      ctx.strokeStyle = hexWithAlpha(accent, 0.5);
      ctx.lineWidth = Math.max(1, Math.round(h * 0.0016));
      ctx.stroke();
      ctx.font = badgeFont;
      ctx.fillStyle = accent;
      ctx.fillText(badgeText, leftX + badgePadX, cursorY + badgeH / 2 + 1, badgeMaxTextW);
      cursorY += badgeH + badgeGap;
    }

    ctx.font = titleFont;
    ctx.fillStyle = text;
    for (const line of titleLines) {
      ctx.fillText(line, leftX, cursorY + titleLineH / 2, maxTextW);
      cursorY += titleLineH;
    }

    if (subLines.length) {
      cursorY += subGap;
      ctx.font = subFont;
      ctx.fillStyle = hexWithAlpha(text, 0.78);
      for (const line of subLines) {
        ctx.fillText(line, leftX, cursorY + subLineH / 2, maxTextW);
        cursorY += subLineH;
      }
    }
    ctx.restore();
    return;
  }

  // Centered hero layout for 'title' and 'outro'
  const isOutro = card.layout === 'outro';
  const centerX = w / 2;
  const maxTextW = Math.round(w * 0.78);
  const logoSize = logo ? fitLogoSize(logo, Math.round(w * 0.18), Math.round(h * (isOutro ? 0.1 : 0.085))) : undefined;
  const badgeSize = Math.max(13, Math.round(h * 0.022));
  const badgeFont = brandingFontCss(font, 700, badgeSize);
  const titleSize = Math.max(30, Math.round(h * (isOutro ? 0.064 : 0.076)));
  const titleFont = brandingFontCss(font, 700, titleSize);
  const subSize = Math.max(16, Math.round(h * 0.032));
  const subFont = brandingFontCss(font, 400, subSize);

  const titleLines = wrapTextLines(card.title, maxTextW, titleFont, measure, 3);
  const subLines = card.subtitle ? wrapTextLines(card.subtitle, maxTextW, subFont, measure, 3) : [];
  const titleLineH = Math.round(titleSize * 1.18);
  const subLineH = Math.round(subSize * 1.42);
  const logoGap = logoSize ? Math.round(h * 0.038) : 0;
  const badgeH = card.badge ? Math.round(badgeSize * 1.85) : 0;
  const badgeGap = card.badge ? Math.round(h * 0.028) : 0;
  const dividerGap = Math.round(h * 0.032);
  const dividerH = Math.max(3, Math.round(h * 0.005));
  const subGap = subLines.length ? Math.round(h * 0.03) : 0;

  const totalH = (logoSize ? logoSize.height + logoGap : 0)
    + (card.badge ? badgeH + badgeGap : 0)
    + titleLines.length * titleLineH
    + dividerGap + dividerH
    + (subLines.length ? subGap + subLines.length * subLineH : 0);

  let cursorY = Math.round((h - totalH) / 2);

  if (logo && logoSize) {
    ctx.drawImage(logo, centerX - logoSize.width / 2, cursorY, logoSize.width, logoSize.height);
    cursorY += logoSize.height + logoGap;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (card.badge) {
    const badgePadX = Math.round(h * 0.018);
    const badgeMaxTextW = Math.max(1, maxTextW - badgePadX * 2);
    const badgeText = truncateText(card.badge, badgeMaxTextW, badgeFont, measure);
    const badgeW = Math.min(maxTextW, Math.round(measure(badgeFont, badgeText) + badgePadX * 2));
    const pillRect = { x: Math.round(centerX - badgeW / 2), y: cursorY, width: badgeW, height: badgeH };
    traceRoundedRect(ctx, pillRect, Math.round(badgeH / 2));
    ctx.fillStyle = hexWithAlpha(accent, 0.16);
    ctx.fill();
    ctx.strokeStyle = hexWithAlpha(accent, 0.5);
    ctx.lineWidth = Math.max(1, Math.round(h * 0.0016));
    ctx.stroke();
    ctx.font = badgeFont;
    ctx.fillStyle = accent;
    ctx.fillText(badgeText, centerX, cursorY + badgeH / 2 + 1, badgeMaxTextW);
    cursorY += badgeH + badgeGap;
  }

  ctx.font = titleFont;
  ctx.fillStyle = text;
  for (const line of titleLines) {
    ctx.fillText(line, centerX, cursorY + titleLineH / 2, maxTextW);
    cursorY += titleLineH;
  }

  cursorY += dividerGap;
  const dividerW = Math.round(w * (isOutro ? 0.12 : 0.08));
  traceRoundedRect(ctx, { x: Math.round(centerX - dividerW / 2), y: cursorY, width: dividerW, height: dividerH }, dividerH / 2);
  ctx.fillStyle = accent;
  ctx.fill();
  cursorY += dividerH;

  if (subLines.length) {
    cursorY += subGap;
    ctx.font = subFont;
    ctx.fillStyle = hexWithAlpha(text, 0.8);
    for (const line of subLines) {
      ctx.fillText(line, centerX, cursorY + subLineH / 2, maxTextW);
      cursorY += subLineH;
    }
  }

  ctx.restore();
}
