import type {
  EffectEndpoint,
  EffectTarget,
  NormalizedBox,
  StampIcon,
  WebVideoEffect,
  WebVideoMeasuredGeometry,
} from './contracts.js';
import { applyEasing, catmullRom, clamp, lerp } from './motion.js';

export type GeometryResolver = (
  effectId: string,
  target: EffectTarget,
  visualId?: string,
) => WebVideoMeasuredGeometry | undefined;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
}

function envelopeAlpha(effect: WebVideoEffect, elapsedMs: number): number {
  if (elapsedMs < effect.start_ms || elapsedMs >= effect.end_ms) return 0;
  const inMs = effect.in_ms ?? 180;
  const outMs = effect.out_ms ?? 180;
  let alpha = 1;
  if (inMs > 0 && elapsedMs - effect.start_ms < inMs) {
    alpha = Math.min(alpha, applyEasing((elapsedMs - effect.start_ms) / inMs, 'ease-out'));
  }
  if (outMs > 0 && effect.end_ms - elapsedMs < outMs) {
    alpha = Math.min(alpha, applyEasing((effect.end_ms - elapsedMs) / outMs, 'ease-in'));
  }
  return clamp(alpha, 0, 1);
}

function resolveBoxes(
  effectId: string,
  target: EffectTarget,
  visualId: string | undefined,
  resolveGeometry: GeometryResolver,
): { boxes: NormalizedBox[]; words?: NormalizedBox[] } {
  const measured = resolveGeometry(effectId, target, visualId);
  if (measured) {
    const boxes = measured.boxes && measured.boxes.length > 0
      ? measured.boxes
      : measured.box
        ? [measured.box]
        : [];
    if (boxes.length > 0) return { boxes, words: measured.words };
  }
  if (target.boxes && target.boxes.length > 0) return { boxes: target.boxes };
  if (target.box) return { boxes: [target.box] };
  return { boxes: [] };
}

function anchorPoint(box: NormalizedBox, anchor = 'center'): { x: number; y: number } {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  switch (anchor) {
    case 'top-left': return { x: box.x, y: box.y };
    case 'top': case 'top-center': return { x: cx, y: box.y };
    case 'top-right': return { x: box.x + box.width, y: box.y };
    case 'left': case 'center-left': return { x: box.x, y: cy };
    case 'right': case 'center-right': return { x: box.x + box.width, y: cy };
    case 'bottom-left': return { x: box.x, y: box.y + box.height };
    case 'bottom': case 'bottom-center': return { x: cx, y: box.y + box.height };
    case 'bottom-right': return { x: box.x + box.width, y: box.y + box.height };
    case 'center':
    default:
      return { x: cx, y: cy };
  }
}

function resolveEndpoint(
  effectId: string,
  ep: EffectEndpoint,
  visualId: string | undefined,
  resolveGeometry: GeometryResolver,
): { x: number; y: number } | undefined {
  if ('x' in ep && 'y' in ep) return { x: ep.x, y: ep.y };
  const { boxes } = resolveBoxes(effectId, ep.target, visualId, resolveGeometry);
  if (boxes.length === 0) return undefined;
  return anchorPoint(boxes[0], ep.anchor);
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawStampIcon(ctx: CanvasRenderingContext2D, icon: StampIcon, size: number, color: string): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.14);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const r = size * 0.42;
  switch (icon) {
    case 'check':
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, 0);
      ctx.lineTo(-r * 0.15, r * 0.55);
      ctx.lineTo(r * 0.8, -r * 0.55);
      ctx.stroke();
      break;
    case 'cross':
      ctx.beginPath();
      ctx.moveTo(-r * 0.55, -r * 0.55);
      ctx.lineTo(r * 0.55, r * 0.55);
      ctx.moveTo(r * 0.55, -r * 0.55);
      ctx.lineTo(-r * 0.55, r * 0.55);
      ctx.stroke();
      break;
    case 'warning':
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.75);
      ctx.lineTo(r * 0.78, r * 0.65);
      ctx.lineTo(-r * 0.78, r * 0.65);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.25);
      ctx.lineTo(0, r * 0.18);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, r * 0.42, size * 0.06, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'star':
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r * 0.85 : r * 0.38;
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    case 'info':
      ctx.beginPath();
      ctx.arc(0, -r * 0.42, size * 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.1);
      ctx.lineTo(0, r * 0.58);
      ctx.stroke();
      break;
    case 'arrow-right':
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, 0);
      ctx.lineTo(r * 0.65, 0);
      ctx.moveTo(r * 0.15, -r * 0.48);
      ctx.lineTo(r * 0.68, 0);
      ctx.lineTo(r * 0.15, r * 0.48);
      ctx.stroke();
      break;
  }
  ctx.restore();
}

export function paintWebVideoEffects(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  effects: WebVideoEffect[],
  elapsedMs: number,
  resolveGeometry: GeometryResolver,
): void {
  ctx.clearRect(0, 0, width, height);
  if (effects.length === 0 || width <= 0 || height <= 0) return;

  for (const effect of effects) {
    const env = envelopeAlpha(effect, elapsedMs);
    if (env <= 0) continue;

    ctx.save();
    switch (effect.kind) {
      case 'highlight': {
        const { boxes, words } = resolveBoxes(effect.id, effect.target, effect.visual, resolveGeometry);
        const padX = (effect.padding?.x ?? 0.004) * width;
        const padY = (effect.padding?.y ?? 0.004) * height;
        const radius = effect.radius ?? 6;
        ctx.globalCompositeOperation = effect.blend === 'darken' ? 'darken' : 'source-over';
        ctx.fillStyle = hexToRgba(effect.color, effect.opacity * env);

        if (effect.words && effect.words.length > 0 && words && words.length > 0) {
          for (const w of effect.words) {
            if (elapsedMs < w.start_ms) continue;
            const wb = words[w.index];
            if (!wb) continue;
            const prog = w.end_ms > w.start_ms ? clamp((elapsedMs - w.start_ms) / (w.end_ms - w.start_ms), 0, 1) : 1;
            const rx = wb.x * width - padX;
            const ry = wb.y * height - padY;
            const rw = (wb.width * width + padX * 2) * prog;
            const rh = wb.height * height + padY * 2;
            roundedRectPath(ctx, rx, ry, Math.max(1, rw), rh, radius);
            ctx.fill();
          }
        } else {
          const revealProg = effect.words && effect.words.length > 0
            ? clamp(
                effect.words.filter(w => elapsedMs >= w.start_ms).length / effect.words.length,
                0,
                1,
              )
            : 1;
          for (const b of boxes) {
            const rx = b.x * width - padX;
            const ry = b.y * height - padY;
            const rw = (b.width * width + padX * 2) * revealProg;
            const rh = b.height * height + padY * 2;
            if (rw <= 0) continue;
            roundedRectPath(ctx, rx, ry, rw, rh, radius);
            ctx.fill();
          }
        }
        break;
      }

      case 'underline': {
        const { boxes, words } = resolveBoxes(effect.id, effect.target, effect.visual, resolveGeometry);
        const offsetPx = (effect.offset ?? 3) * (height / 720);
        const lineW = Math.max(1, effect.width * (height / 720));
        ctx.globalCompositeOperation = effect.blend === 'darken' ? 'darken' : 'source-over';
        ctx.strokeStyle = hexToRgba(effect.color, effect.opacity * env);
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        if (effect.style === 'dashed') ctx.setLineDash([lineW * 3, lineW * 2]);

        const drawUnderline = (b: NormalizedBox, prog: number) => {
          const x1 = b.x * width;
          const x2 = x1 + b.width * width * clamp(prog, 0, 1);
          const y = (b.y + b.height) * height + offsetPx;
          if (x2 <= x1) return;
          ctx.beginPath();
          ctx.moveTo(x1, y);
          ctx.lineTo(x2, y);
          ctx.stroke();
        };

        if (effect.words && effect.words.length > 0 && words && words.length > 0) {
          for (const w of effect.words) {
            if (elapsedMs < w.start_ms) continue;
            const wb = words[w.index];
            if (!wb) continue;
            const prog = w.end_ms > w.start_ms ? clamp((elapsedMs - w.start_ms) / (w.end_ms - w.start_ms), 0, 1) : 1;
            drawUnderline(wb, prog);
          }
        } else {
          const span = Math.max(1, Math.min(effect.in_ms ?? 350, effect.end_ms - effect.start_ms));
          const wipe = effect.words && effect.words.length > 0
            ? clamp(effect.words.filter(w => elapsedMs >= w.start_ms).length / effect.words.length, 0, 1)
            : applyEasing(clamp((elapsedMs - effect.start_ms) / span, 0, 1), 'ease-out');
          for (const b of boxes) drawUnderline(b, wipe);
        }
        break;
      }

      case 'spotlight': {
        const allBoxes: NormalizedBox[] = [];
        for (const t of effect.targets) {
          allBoxes.push(...resolveBoxes(effect.id, t, effect.visual, resolveGeometry).boxes);
        }
        const padX = (effect.padding?.x ?? 0.012) * width;
        const padY = (effect.padding?.y ?? 0.012) * height;
        const r = effect.radius ?? 14;
        const bg = effect.color ?? '#000000';

        // Offscreen-free evenodd cutout mask
        ctx.fillStyle = hexToRgba(bg, effect.opacity * env);
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        for (const b of allBoxes) {
          const x = b.x * width - padX;
          const y = b.y * height - padY;
          const w = b.width * width + padX * 2;
          const h = b.height * height + padY * 2;
          if (effect.shape === 'ellipse') {
            ctx.moveTo(x + w, y + h / 2);
            ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2, true);
          } else {
            const rad = Math.min(r, w / 2, h / 2);
            ctx.moveTo(x + rad, y);
            ctx.lineTo(x + rad, y);
            ctx.quadraticCurveTo(x, y, x, y + rad);
            ctx.lineTo(x, y + h - rad);
            ctx.quadraticCurveTo(x, y + h, x + rad, y + h);
            ctx.lineTo(x + w - rad, y + h);
            ctx.quadraticCurveTo(x + w, y + h, x + w, y + h - rad);
            ctx.lineTo(x + w, y + rad);
            ctx.quadraticCurveTo(x + w, y, x + w - rad, y);
            ctx.closePath();
          }
        }
        ctx.fill('evenodd');
        break;
      }

      case 'laser': {
        const resolvedPts: Array<{ x: number; y: number; dwell: number }> = [];
        for (const pt of effect.points) {
          const coord = resolveEndpoint(effect.id, pt, effect.visual, resolveGeometry);
          if (coord) resolvedPts.push({ x: coord.x, y: coord.y, dwell: pt.dwell_ms ?? 0 });
        }
        if (resolvedPts.length === 0) break;

        const totalDur = Math.max(1, effect.end_ms - effect.start_ms);
        const samplePos = (tMs: number): { x: number; y: number } => {
          if (resolvedPts.length === 1) return resolvedPts[0];
          const progress = clamp((tMs - effect.start_ms) / totalDur, 0, 1);
          const segs = resolvedPts.length - 1;
          const f = progress * segs;
          const idx = Math.min(segs - 1, Math.floor(f));
          const localT = f - idx;
          if (effect.interpolation === 'smooth' && resolvedPts.length >= 3) {
            const p0 = resolvedPts[Math.max(0, idx - 1)];
            const p1 = resolvedPts[idx];
            const p2 = resolvedPts[idx + 1];
            const p3 = resolvedPts[Math.min(resolvedPts.length - 1, idx + 2)];
            return {
              x: catmullRom(p0.x, p1.x, p2.x, p3.x, localT),
              y: catmullRom(p0.y, p1.y, p2.y, p3.y, localT),
            };
          }
          return {
            x: lerp(resolvedPts[idx].x, resolvedPts[idx + 1].x, localT),
            y: lerp(resolvedPts[idx].y, resolvedPts[idx + 1].y, localT),
          };
        };

        const trailMs = effect.trail_ms ?? 260;
        const steps = 16;
        const rPx = Math.max(2, effect.radius * (height / 720));
        if (trailMs > 0) {
          for (let i = steps; i >= 1; i--) {
            const sampleT = elapsedMs - (trailMs * i) / steps;
            if (sampleT < effect.start_ms) continue;
            const p = samplePos(sampleT);
            const frac = 1 - i / (steps + 1);
            ctx.fillStyle = hexToRgba(effect.color, effect.opacity * env * frac * 0.45);
            ctx.beginPath();
            ctx.arc(p.x * width, p.y * height, rPx * (0.4 + 0.6 * frac), 0, Math.PI * 2);
            ctx.fill();
          }
        }

        const head = samplePos(elapsedMs);
        const hx = head.x * width;
        const hy = head.y * height;
        const glow = (effect.glow ?? 14) * (height / 720);
        if (glow > 0) {
          const grad = ctx.createRadialGradient(hx, hy, rPx * 0.3, hx, hy, rPx + glow);
          grad.addColorStop(0, hexToRgba(effect.color, effect.opacity * env * 0.7));
          grad.addColorStop(1, hexToRgba(effect.color, 0));
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(hx, hy, rPx + glow, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = hexToRgba(effect.color, effect.opacity * env);
        ctx.beginPath();
        ctx.arc(hx, hy, rPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = hexToRgba('#ffffff', 0.85 * env);
        ctx.beginPath();
        ctx.arc(hx, hy, rPx * 0.42, 0, Math.PI * 2);
        ctx.fill();
        break;
      }

      case 'arrow': {
        const pFrom = resolveEndpoint(effect.id, effect.from, effect.visual, resolveGeometry);
        const pTo = resolveEndpoint(effect.id, effect.to, effect.visual, resolveGeometry);
        if (!pFrom || !pTo) break;

        const x1 = pFrom.x * width;
        const y1 = pFrom.y * height;
        const x2 = pTo.x * width;
        const y2 = pTo.y * height;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const len = Math.hypot(dx, dy) || 1;
        const curve = effect.curve ?? 0;
        const cx = (x1 + x2) / 2 - (dy / len) * curve * len;
        const cy = (y1 + y2) / 2 + (dx / len) * curve * len;

        const drawDur = Math.max(1, Math.min(effect.in_ms ?? 320, effect.end_ms - effect.start_ms));
        const prog = applyEasing(clamp((elapsedMs - effect.start_ms) / drawDur, 0, 1), 'ease-out');

        // Subdivide quadratic Bezier up to prog
        const qx = lerp(lerp(x1, cx, prog), lerp(cx, x2, prog), prog);
        const qy = lerp(lerp(y1, cy, prog), lerp(cy, y2, prog), prog);
        const c1x = lerp(x1, cx, prog);
        const c1y = lerp(y1, cy, prog);

        const lw = Math.max(1.5, effect.width * (height / 720));
        ctx.strokeStyle = hexToRgba(effect.color, effect.opacity * env);
        ctx.fillStyle = hexToRgba(effect.color, effect.opacity * env);
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(c1x, c1y, qx, qy);
        ctx.stroke();

        // Arrowhead tangent at prog
        const tx = 2 * (1 - prog) * (cx - x1) + 2 * prog * (x2 - cx);
        const ty = 2 * (1 - prog) * (cy - y1) + 2 * prog * (y2 - cy);
        const angle = Math.atan2(ty, tx);
        const headLen = Math.max(10, lw * 3.6);
        ctx.beginPath();
        ctx.moveTo(qx, qy);
        ctx.lineTo(qx - headLen * Math.cos(angle - Math.PI / 6), qy - headLen * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(qx - headLen * Math.cos(angle + Math.PI / 6), qy - headLen * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
        break;
      }

      case 'stamp': {
        const { boxes } = resolveBoxes(effect.id, effect.target, effect.visual, resolveGeometry);
        if (boxes.length === 0) break;
        const pt = anchorPoint(boxes[0], effect.anchor ?? 'top-right');
        const sx = pt.x * width;
        const sy = pt.y * height;
        const baseScale = (effect.scale ?? 1) * (height / 720);
        let popScale = 1;
        if (effect.motion === 'pop') {
          const inMs = Math.max(1, effect.in_ms ?? 220);
          const p = clamp((elapsedMs - effect.start_ms) / inMs, 0, 1);
          popScale = p < 0.7 ? lerp(0.5, 1.12, p / 0.7) : lerp(1.12, 1, (p - 0.7) / 0.3);
        }

        ctx.translate(sx, sy);
        if (effect.rotation_deg) ctx.rotate((effect.rotation_deg * Math.PI) / 180);
        ctx.scale(popScale, popScale);
        ctx.globalAlpha = (effect.opacity ?? 1) * env;

        const fontSize = Math.round(15 * baseScale);
        ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
        const textW = effect.text ? ctx.measureText(effect.text).width : 0;
        const iconSize = effect.icon ? 18 * baseScale : 0;
        const gap = effect.icon && effect.text ? 7 * baseScale : 0;
        const padX = 12 * baseScale;
        const padY = 7 * baseScale;
        const pillW = padX * 2 + iconSize + gap + textW;
        const pillH = padY * 2 + Math.max(iconSize, fontSize * 1.15);

        roundedRectPath(ctx, -pillW / 2, -pillH / 2, pillW, pillH, pillH / 2);
        ctx.fillStyle = effect.background ?? '#0f172a';
        ctx.fill();
        ctx.strokeStyle = effect.color;
        ctx.lineWidth = Math.max(1.5, 2 * baseScale);
        ctx.stroke();

        let cursorX = -pillW / 2 + padX;
        if (effect.icon) {
          ctx.save();
          ctx.translate(cursorX + iconSize / 2, 0);
          drawStampIcon(ctx, effect.icon, iconSize, effect.color);
          ctx.restore();
          cursorX += iconSize + gap;
        }
        if (effect.text) {
          ctx.fillStyle = effect.color;
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'left';
          ctx.fillText(effect.text, cursorX, 1);
        }
        break;
      }

      case 'cursor': {
        const samples = effect.samples;
        if (!samples || samples.length === 0) break;
        let cx = samples[0].x;
        let cy = samples[0].y;
        if (elapsedMs >= samples[samples.length - 1].at_ms) {
          cx = samples[samples.length - 1].x;
          cy = samples[samples.length - 1].y;
        } else if (elapsedMs > samples[0].at_ms) {
          let i = 0;
          while (i < samples.length - 1 && samples[i + 1].at_ms <= elapsedMs) i++;
          const a = samples[i];
          const b = samples[i + 1];
          const span = Math.max(1, b.at_ms - a.at_ms);
          const t = clamp((elapsedMs - a.at_ms) / span, 0, 1);
          cx = lerp(a.x, b.x, t);
          cy = lerp(a.y, b.y, t);
        }

        const color = effect.color ?? '#38bdf8';
        const px = cx * width;
        const py = cy * height;
        const scale = height / 720;

        // Click ripples
        if (effect.clicks) {
          for (const click of effect.clicks) {
            const dur = click.duration_ms ?? 450;
            const dt = elapsedMs - click.at_ms;
            if (dt < 0 || dt > dur) continue;
            const p = dt / dur;
            const r = lerp(4 * scale, 28 * scale, applyEasing(p, 'ease-out'));
            ctx.strokeStyle = hexToRgba(color, (1 - p) * env * 0.9);
            ctx.lineWidth = Math.max(1.5, 2.5 * scale);
            ctx.beginPath();
            ctx.arc(click.x * width, click.y * height, r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }

        // Pointer arrow
        ctx.save();
        ctx.translate(px, py);
        ctx.scale(scale, scale);
        ctx.globalAlpha = env;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 22);
        ctx.lineTo(5.5, 17);
        ctx.lineTo(10, 25);
        ctx.lineTo(13, 23.5);
        ctx.lineTo(8.5, 15.5);
        ctx.lineTo(16, 15.5);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#0b0f19';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
        break;
      }
    }
    ctx.restore();
  }
}
