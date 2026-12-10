import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');
const EMU_W = 12_192_000;
const EMU_H = 6_858_000;

const emuX = fraction => Math.round(fraction * EMU_W);
const emuY = fraction => Math.round(fraction * EMU_H);

function escapeXml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function runFfmpeg(args, stdinBuffer) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: [stdinBuffer ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${stderr}`));
    });
    if (stdinBuffer) child.stdin.end(stdinBuffer);
  });
}

function renderSharpnessGrid() {
  const size = 432;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const half = size / 2;

  ctx.fillStyle = '#0b1120';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#020617';
  ctx.fillRect(8, 8, half - 12, half - 12);
  ctx.fillStyle = '#f8fafc';
  for (let x = 14; x < half - 10; x += 2) ctx.fillRect(x, 14, 1, 90);
  for (let y = 112; y < half - 10; y += 2) ctx.fillRect(14, y, half - 28, 1);

  ctx.fillStyle = '#020617';
  ctx.fillRect(half + 4, 8, half - 12, half - 12);
  ctx.fillStyle = '#38bdf8';
  for (let x = half + 10; x < size - 14; x += 4) ctx.fillRect(x, 14, 2, 90);
  for (let y = 112; y < half - 10; y += 4) ctx.fillRect(half + 10, y, half - 28, 2);

  ctx.fillStyle = '#020617';
  ctx.fillRect(8, half + 4, half - 12, half - 12);
  for (let row = 0, y = half + 12; y + 4 <= half + 104; row++, y += 4) {
    for (let col = 0, x = 14; x + 4 <= half - 14; col++, x += 4) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#f8fafc' : '#1e293b';
      ctx.fillRect(x, y, 4, 4);
    }
  }
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1;
  for (let offset = 0; offset < 160; offset += 8) {
    ctx.beginPath();
    ctx.moveTo(14 + offset, half + 114);
    ctx.lineTo(Math.min(half - 14, 14 + offset + 84), Math.min(size - 14, half + 198));
    ctx.stroke();
  }

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(half + 4, half + 4, half - 12, half - 12);
  ctx.fillStyle = '#0f172a';
  const rows = [
    { px: 9, y: half + 28, text: '9px MONO 0123456789' },
    { px: 11, y: half + 54, text: '11px SCALE 1920x1080' },
    { px: 14, y: half + 84, text: '14px MAGNIFIER TEST' },
    { px: 18, y: half + 118, text: '18px ZOOM TARGET' },
  ];
  for (const row of rows) {
    ctx.font = `bold ${row.px}px Menlo, Consolas, monospace`;
    ctx.fillText(row.text, half + 12, row.y);
  }
  const swatches = ['#ef4444', '#22c55e', '#3b82f6', '#eab308', '#a855f7', '#0f172a'];
  swatches.forEach((color, idx) => {
    ctx.fillStyle = color;
    ctx.fillRect(half + 12 + idx * 30, size - 48, 26, 26);
  });

  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 2;
  for (const radius of [22, 46]) {
    ctx.beginPath();
    ctx.arc(half, half, radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(half - 58, half);
  ctx.lineTo(half + 58, half);
  ctx.moveTo(half, half - 58);
  ctx.lineTo(half, half + 58);
  ctx.stroke();

  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  return canvas.toBuffer('image/png');
}

function renderOverlayBadge() {
  const width = 320;
  const height = 96;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.beginPath();
  ctx.roundRect(4, 4, width - 8, height - 8, 14);
  ctx.fill();

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(4, 4, width - 8, height - 8, 14);
  ctx.stroke();

  ctx.fillStyle = '#22d3ee';
  ctx.beginPath();
  ctx.arc(36, 48, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px Arial, sans-serif';
  ctx.fillText('FRAME OVERLAY', 64, 44);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '14px Menlo, Consolas, monospace';
  ctx.fillText('FIXED OUTPUT SPACE', 64, 68);

  return canvas.toBuffer('image/png');
}

function drawCalibrationVideoFrame(ctx, width, height, frameIndex, totalFrames) {
  const timeMs = Math.round((frameIndex * 1000) / 30);
  const isPip1 = frameIndex === 15;
  const isPip2 = frameIndex === 45;
  const isPip = isPip1 || isPip2;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 0, width, 68);
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 20px Menlo, Consolas, monospace';
  ctx.fillText('SLIDEVIDEO AV SYNC & FRAME STEPPER · 30 FPS', 28, 42);

  const label = `F${String(frameIndex).padStart(2, '0')}/59  ${String(timeMs).padStart(4, '0')} ms`;
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px Menlo, Consolas, monospace';
  ctx.fillText(label, 620, 44);

  const gridLeft = 28;
  const gridTop = 88;
  const cellW = 50;
  const cellH = 42;
  const gap = 5;
  for (let i = 0; i < totalFrames; i++) {
    const col = i % 10;
    const row = Math.floor(i / 10);
    const x = gridLeft + col * (cellW + gap);
    const y = gridTop + row * (cellH + gap);
    if (i === frameIndex) ctx.fillStyle = '#22d3ee';
    else if (i === frameIndex - 1) ctx.fillStyle = '#0e7490';
    else if (i === 15 || i === 45) ctx.fillStyle = '#334155';
    else ctx.fillStyle = '#162032';
    ctx.fillRect(x, y, cellW, cellH);

    ctx.fillStyle = i === frameIndex ? '#020617' : '#94a3b8';
    ctx.font = 'bold 15px Menlo, Consolas, monospace';
    ctx.fillText(String(i).padStart(2, '0'), x + 14, y + 27);
  }

  const quadLeft = 602;
  const quadTop = 88;
  const quadW = 160;
  const quadH = 82;
  const quadGap = 10;
  const activeSlot = Math.floor((frameIndex % 60) / 15);
  const slotColors = ['#f97316', '#22c55e', '#38bdf8', '#eab308'];
  for (let slot = 0; slot < 4; slot++) {
    const sx = quadLeft + (slot % 2) * (quadW + quadGap);
    const sy = quadTop + Math.floor(slot / 2) * (quadH + quadGap);
    ctx.fillStyle = slot === activeSlot ? slotColors[slot] : '#162032';
    ctx.fillRect(sx, sy, quadW, quadH);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx, sy, quadW, quadH);
    ctx.fillStyle = slot === activeSlot ? '#020617' : '#64748b';
    ctx.font = 'bold 16px Menlo, Consolas, monospace';
    ctx.fillText(`Q${slot + 1} ${slot * 500}ms`, sx + 22, sy + 47);
  }

  const syncX = 602;
  const syncY = 276;
  const syncW = 330;
  const syncH = 96;
  ctx.fillStyle = isPip ? '#ffffff' : '#111827';
  ctx.fillRect(syncX, syncY, syncW, syncH);
  ctx.strokeStyle = isPip ? '#facc15' : '#475569';
  ctx.lineWidth = 3;
  ctx.strokeRect(syncX, syncY, syncW, syncH);
  ctx.fillStyle = isPip ? '#020617' : '#94a3b8';
  ctx.font = 'bold 22px Menlo, Consolas, monospace';
  ctx.fillText(
    isPip1 ? 'SYNC PIP 1 · 0500 ms' : isPip2 ? 'SYNC PIP 2 · 1500 ms' : 'SYNC IDLE (NO TONE)',
    syncX + 26,
    syncY + 56,
  );

  const barY = 402;
  const colors = ['#ef4444', '#eab308', '#22c55e', '#06b6d4', '#3b82f6', '#d946ef', '#ffffff'];
  const colorW = Math.floor((width - 56) / colors.length);
  colors.forEach((color, idx) => {
    ctx.fillStyle = color;
    ctx.fillRect(28 + idx * colorW, barY, colorW, 56);
  });

  const grays = ['#000000', '#404040', '#808080', '#bfbfbf', '#ffffff'];
  const grayW = Math.floor((width - 56) / grays.length);
  grays.forEach((gray, idx) => {
    ctx.fillStyle = gray;
    ctx.fillRect(28 + idx * grayW, barY + 62, grayW, 48);
  });
}

async function generateCalibrationVideo(mp4Path) {
  const width = 960;
  const height = 540;
  const fps = 30;
  const totalFrames = 60;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const rawFrames = Buffer.alloc(width * height * 4 * totalFrames);
  let posterPng = null;

  for (let f = 0; f < totalFrames; f++) {
    drawCalibrationVideoFrame(ctx, width, height, f, totalFrames);
    if (f === 0) posterPng = canvas.toBuffer('image/png');
    const rgba = canvas.data();
    rgba.copy(rawFrames, f * width * height * 4);
  }

  const sampleRate = 48_000;
  const totalSamples = sampleRate * 2;
  const pcm = Buffer.alloc(totalSamples * 2);
  const pipWindows = [
    { start: Math.round(0.5 * sampleRate), length: Math.round(sampleRate / fps) },
    { start: Math.round(1.5 * sampleRate), length: Math.round(sampleRate / fps) },
  ];
  const fadeSamples = 96;
  for (const pip of pipWindows) {
    for (let i = 0; i < pip.length; i++) {
      let env = 1;
      if (i < fadeSamples) env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
      else if (i >= pip.length - fadeSamples) env = 0.5 * (1 - Math.cos((Math.PI * (pip.length - 1 - i)) / fadeSamples));
      const sample = Math.sin((2 * Math.PI * 1000 * i) / sampleRate) * 0.65 * env;
      pcm.writeInt16LE(Math.round(sample * 32767), (pip.start + i) * 2);
    }
  }

  const pcmTemp = `${mp4Path}.pcm`;
  await writeFile(pcmTemp, pcm);
  try {
    await runFfmpeg([
      '-y', '-v', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', '-',
      '-f', 's16le', '-ar', String(sampleRate), '-ac', '1', '-i', pcmTemp,
      '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', '15', '-bf', '0',
      '-crf', '18', '-preset', 'fast',
      '-c:a', 'aac', '-b:a', '128k', '-ar', String(sampleRate),
      '-movflags', '+faststart',
      mp4Path,
    ], rawFrames);
  } finally {
    await rm(pcmTemp, { force: true });
  }

  return posterPng;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function readZipEntries(archive) {
  let eocd = archive.length - 22;
  while (eocd >= 0 && archive.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('Invalid ZIP archive');
  const count = archive.readUInt16LE(eocd + 10);
  let pos = archive.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    if (archive.readUInt32LE(pos) !== 0x02014b50) throw new Error('Invalid central directory header');
    const method = archive.readUInt16LE(pos + 10);
    const compressedSize = archive.readUInt32LE(pos + 20);
    const nameLen = archive.readUInt16LE(pos + 28);
    const extraLen = archive.readUInt16LE(pos + 30);
    const commentLen = archive.readUInt16LE(pos + 32);
    const localOffset = archive.readUInt32LE(pos + 42);
    const name = archive.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    const localNameLen = archive.readUInt16LE(localOffset + 26);
    const localExtraLen = archive.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = archive.subarray(dataStart, dataStart + compressedSize);
    files.set(name, method === 0 ? raw : inflateRawSync(raw));
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const dosTime = 0x0000;
  const dosDate = ((1980 - 1980) << 9) | (1 << 5) | 1;

  for (const { name, data, store = false } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const crc = crc32(raw);
    const compressed = store ? raw : deflateRawSync(raw, { level: 9 });
    const useStore = store || compressed.length >= raw.length;
    const body = useStore ? raw : compressed;
    const method = useStore ? 0 : 8;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + body.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function runXml({ text, font = 'Aptos', sizePt = 14, color = 'F8FAFC', bold = false, italic = false }) {
  return `<a:r><a:rPr lang="en-US" sz="${Math.round(sizePt * 100)}"${bold ? ' b="1"' : ''}${italic ? ' i="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${escapeXml(font)}"/><a:ea typeface="${escapeXml(font)}"/><a:cs typeface="${escapeXml(font)}"/></a:rPr><a:t>${escapeXml(text)}</a:t></a:r>`;
}

function paraXml(runs, { align = 'l', spaceAfterPt = 0, linePct = 125000 } = {}) {
  const spcAft = spaceAfterPt > 0 ? `<a:spcAft><a:spcPts val="${Math.round(spaceAfterPt * 100)}"/></a:spcAft>` : '';
  return `<a:p><a:pPr algn="${align}" marL="0" indent="0"><a:lnSpc><a:spcPct val="${linePct}"/></a:lnSpc>${spcAft}<a:buNone/></a:pPr>${runs.join('')}<a:endParaRPr lang="en-US" sz="1200" dirty="0"/></a:p>`;
}

function shapeXml({
  id, name, x, y, w, h,
  fill = '1E293B', border = '475569', borderPt = 1.5, dash = 'solid',
  round = true, anchor = 'ctr', padPt = [8, 10, 8, 10], paragraphs,
}) {
  const geom = round
    ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 6000"/></a:avLst></a:prstGeom>`
    : `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`;
  const fillNode = fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : '<a:noFill/>';
  const lnNode = border
    ? `<a:ln w="${Math.round(borderPt * 12700)}"><a:solidFill><a:srgbClr val="${border}"/></a:solidFill><a:prstDash val="${dash}"/></a:ln>`
    : '<a:ln><a:noFill/></a:ln>';
  const [topPt, rightPt, bottomPt, leftPt] = padPt;
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${emuX(x)}" y="${emuY(y)}"/><a:ext cx="${emuX(w)}" cy="${emuY(h)}"/></a:xfrm>${geom}${fillNode}${lnNode}</p:spPr><p:txBody><a:bodyPr wrap="square" rtlCol="0" anchor="${anchor}" lIns="${Math.round(leftPt * 12700)}" tIns="${Math.round(topPt * 12700)}" rIns="${Math.round(rightPt * 12700)}" bIns="${Math.round(bottomPt * 12700)}"/><a:lstStyle/>${paragraphs.join('')}</p:txBody></p:sp>`;
}

function pictureXml({ id, name, rId, x, y, w, h }) {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${emuX(x)}" y="${emuY(y)}"/><a:ext cx="${emuX(w)}" cy="${emuY(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

function videoShapeXml({ id, name, mediaRId, videoRId, posterRId, x, y, w, h }) {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${escapeXml(name)}"><a:hlinkClick r:id="" action="ppaction://media"/></p:cNvPr><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr><a:videoFile r:link="${videoRId}"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" r:embed="${mediaRId}"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${posterRId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${emuX(x)}" y="${emuY(y)}"/><a:ext cx="${emuX(w)}" cy="${emuY(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

function tableXml({ id, name, x, y, w, h, colFractions, rows }) {
  const totalW = emuX(w);
  const totalH = emuY(h);
  const rowH = Math.floor(totalH / rows.length);
  const gridCols = colFractions.map(f => `<a:gridCol w="${Math.round(totalW * f)}"/>`).join('');
  const cellBorder = tag => `<a:${tag} w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:srgbClr val="475569"/></a:solidFill><a:prstDash val="solid"/></a:${tag}>`;
  const borders = ['lnL', 'lnR', 'lnT', 'lnB'].map(cellBorder).join('');
  const trNodes = rows.map((cells, rIdx) => {
    const isHeader = rIdx === 0;
    const tcNodes = cells.map(cellText => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paraXml([
      runXml({ text: cellText, font: 'Aptos', sizePt: 12.5, color: isHeader ? '38BDF8' : 'F8FAFC', bold: isHeader }),
    ])}</a:txBody><a:tcPr marL="91440" marR="91440" marT="57150" marB="57150" anchor="ctr">${borders}<a:solidFill><a:srgbClr val="${isHeader ? '0F172A' : '1E293B'}"/></a:solidFill></a:tcPr></a:tc>`).join('');
    return `<a:tr h="${rowH}">${tcNodes}</a:tr>`;
  }).join('');
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${emuX(x)}" y="${emuY(y)}"/><a:ext cx="${totalW}" cy="${totalH}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="0"/><a:tblGrid>${gridCols}</a:tblGrid>${trNodes}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

function slideDocumentXml(slideName, childrenXml, timingXml = '') {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld name="${escapeXml(slideName)}"><p:bg><p:bgPr><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${childrenXml.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${timingXml}</p:sld>`;
}

function notesDocumentXml(slideNumber, noteText) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${escapeXml(noteText)}</a:t></a:r><a:endParaRPr lang="en-US" dirty="0"/></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="10"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{F7021451-1387-4CA6-816F-3879F97B5CBC}" type="slidenum"><a:rPr lang="en-US"/><a:t>${slideNumber}</a:t></a:fld><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
}

function buildReferencePptx({ sharpnessPng, videoMp4, videoPosterPng, boilerplate }) {
  const slide1 = slideDocumentXml('geometry-and-nodes', [
    shapeXml({
      id: 2, name: 'overlay-zone', x: 0.78, y: 0.03, w: 0.20, h: 0.09,
      fill: '111827', border: '475569', borderPt: 1.5, dash: 'dash', padPt: [4, 6, 4, 6],
      paragraphs: [
        paraXml([runXml({ text: 'OVERLAY SAFE ZONE', font: 'Consolas', sizePt: 9.5, color: '94A3B8', bold: true })], { align: 'ctr' }),
        paraXml([runXml({ text: '[0.78, 0.03, 0.20, 0.09]', font: 'Consolas', sizePt: 9, color: '94A3B8' })], { align: 'ctr' }),
      ],
    }),
    shapeXml({
      id: 3, name: 'origin-marker', x: 0.02, y: 0.02, w: 0.10, h: 0.06,
      fill: '1E293B', border: '38BDF8', borderPt: 1, padPt: [3, 4, 3, 4],
      paragraphs: [paraXml([runXml({ text: '(0.02, 0.02)', font: 'Consolas', sizePt: 10.5, color: '38BDF8', bold: true })], { align: 'ctr' })],
    }),
    shapeXml({
      id: 4, name: 'slide-title', x: 0.14, y: 0.03, w: 0.60, h: 0.08,
      fill: null, border: null, round: false, padPt: [0, 4, 0, 4],
      paragraphs: [paraXml([runXml({ text: '01 · Geometry, Contrast & Node Targets', font: 'Aptos', sizePt: 21, color: 'F8FAFC', bold: true })])],
    }),
    shapeXml({
      id: 5, name: 'swatch-light', x: 0.05, y: 0.17, w: 0.26, h: 0.22,
      fill: 'F8FAFC', border: 'CBD5E1', borderPt: 2,
      paragraphs: [
        paraXml([runXml({ text: 'Light Swatch', font: 'Aptos', sizePt: 15, color: '0F172A', bold: true })], { spaceAfterPt: 4 }),
        paraXml([runXml({ text: 'Darken blend keeps dark text readable.', font: 'Aptos', sizePt: 12, color: '1E293B' })]),
      ],
    }),
    shapeXml({
      id: 6, name: 'swatch-dark', x: 0.34, y: 0.17, w: 0.26, h: 0.22,
      fill: '1E293B', border: '475569', borderPt: 2,
      paragraphs: [
        paraXml([runXml({ text: 'Dark Swatch', font: 'Aptos', sizePt: 15, color: 'F8FAFC', bold: true })], { spaceAfterPt: 4 }),
        paraXml([runXml({ text: 'Source-over, outline, and spotlight target.', font: 'Aptos', sizePt: 12, color: 'CBD5E1' })]),
      ],
    }),
    shapeXml({
      id: 7, name: 'target-square', x: 0.63, y: 0.17, w: 0.12375, h: 0.22,
      fill: '172554', border: '60A5FA', borderPt: 2,
      paragraphs: [
        paraXml([runXml({ text: '1:1 Square', font: 'Aptos', sizePt: 14, color: 'DBEAFE', bold: true })], { align: 'ctr', spaceAfterPt: 3 }),
        paraXml([runXml({ text: 'Circle fit', font: 'Aptos', sizePt: 11.5, color: 'BFDBFE' })], { align: 'ctr' }),
      ],
    }),
    shapeXml({
      id: 8, name: 'target-wide', x: 0.78, y: 0.17, w: 0.17, h: 0.22,
      fill: '14532D', border: '4ADE80', borderPt: 2,
      paragraphs: [
        paraXml([runXml({ text: 'Wide Box', font: 'Aptos', sizePt: 14, color: 'DCFCE7', bold: true })], { align: 'ctr', spaceAfterPt: 3 }),
        paraXml([runXml({ text: 'Ellipse & stamp', font: 'Aptos', sizePt: 11.5, color: 'BBF7D0' })], { align: 'ctr' }),
      ],
    }),
    shapeXml({
      id: 9, name: 'node-ingest', x: 0.05, y: 0.50, w: 0.22, h: 0.22,
      fill: '1E293B', border: '38BDF8', borderPt: 2,
      paragraphs: [
        paraXml([runXml({ text: 'Node A · Ingest', font: 'Aptos', sizePt: 15, color: 'F8FAFC', bold: true })], { spaceAfterPt: 4 }),
        paraXml([runXml({ text: 'x=0.05 y=0.50 w=0.22 h=0.22', font: 'Consolas', sizePt: 11, color: '94A3B8' })]),
      ],
    }),
    shapeXml({
      id: 10, name: 'node-resolve', x: 0.39, y: 0.50, w: 0.22, h: 0.22,
      fill: '1E293B', border: 'A78BFA', borderPt: 2,
      paragraphs: [
        paraXml([runXml({ text: 'Node B · Resolve', font: 'Aptos', sizePt: 15, color: 'F8FAFC', bold: true })], { spaceAfterPt: 4 }),
        paraXml([runXml({ text: 'x=0.39 y=0.50 w=0.22 h=0.22', font: 'Consolas', sizePt: 11, color: '94A3B8' })]),
      ],
    }),
    shapeXml({
      id: 11, name: 'node-encode', x: 0.73, y: 0.50, w: 0.22, h: 0.22,
      fill: '1E293B', border: '34D399', borderPt: 2,
      paragraphs: [
        paraXml([runXml({ text: 'Node C · Encode', font: 'Aptos', sizePt: 15, color: 'F8FAFC', bold: true })], { spaceAfterPt: 4 }),
        paraXml([runXml({ text: 'x=0.73 y=0.50 w=0.22 h=0.22', font: 'Consolas', sizePt: 11, color: '94A3B8' })]),
      ],
    }),
    shapeXml({
      id: 12, name: 'ruler-bar', x: 0.05, y: 0.81, w: 0.75, h: 0.11,
      fill: '111827', border: '334155', borderPt: 1.5,
      paragraphs: [
        paraXml([runXml({ text: 'X RULER · 0.05 --- 0.20 --- 0.35 --- 0.50 --- 0.65 --- 0.80  |  WATERMARK CLEAR > 0.82', font: 'Consolas', sizePt: 11.5, color: 'CBD5E1' })]),
      ],
    }),
  ]);

  const slide2Timing = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="5"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par><p:par><p:cTn id="7" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="8" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="9" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="1" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="10" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="6"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="11" dur="250"/><p:tgtEl><p:spTgt spid="6"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par><p:par><p:cTn id="12" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="2" nodeType="withEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="13" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="7"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="14" dur="250"/><p:tgtEl><p:spTgt spid="7"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst><p:bldLst><p:bldP spid="5" grpId="0"/><p:bldP spid="6" grpId="1"/><p:bldP spid="7" grpId="2"/></p:bldLst></p:timing>`;

  const slide2 = slideDocumentXml('text-reveals-detail', [
    shapeXml({
      id: 2, name: 'slide2-title', x: 0.05, y: 0.03, w: 0.70, h: 0.08,
      fill: null, border: null, round: false, padPt: [0, 4, 0, 4],
      paragraphs: [paraXml([runXml({ text: '02 · Prose Fragments, Click Reveals & Fine Detail', font: 'Aptos', sizePt: 21, color: 'F8FAFC', bold: true })])],
    }),
    shapeXml({
      id: 3, name: 'prose-card', x: 0.05, y: 0.14, w: 0.44, h: 0.32,
      fill: 'F8FAFC', border: 'CBD5E1', borderPt: 2, anchor: 't', padPt: [12, 14, 12, 14],
      paragraphs: [
        paraXml([
          runXml({ text: 'Calibration checks ', font: 'Aptos', sizePt: 14, color: '0F172A' }),
          runXml({ text: 'every word boundary', font: 'Aptos', sizePt: 14, color: '0F172A', bold: true }),
          runXml({ text: ' and every word gap in sequence. A ', font: 'Aptos', sizePt: 14, color: '0F172A' }),
          runXml({ text: 'wrapped multi-line target phrase crosses the line break', font: 'Aptos', sizePt: 14, color: '0F172A', italic: true }),
          runXml({ text: ' cleanly while ', font: 'Aptos', sizePt: 14, color: '0F172A' }),
          runXml({ text: 'inline_code', font: 'Consolas', sizePt: 13, color: '0F172A', bold: true }),
          runXml({ text: ' and 100 ms bounds stay sharp.', font: 'Aptos', sizePt: 14, color: '0F172A' }),
        ], { linePct: 142000 }),
      ],
    }),
    shapeXml({
      id: 4, name: 'reveal-item-0', x: 0.52, y: 0.14, w: 0.43, h: 0.10,
      fill: '1E293B', border: '64748B', borderPt: 2,
      paragraphs: [paraXml([runXml({ text: '1. Base item visible at click 0', font: 'Aptos', sizePt: 14, color: 'F8FAFC', bold: true })])],
    }),
    shapeXml({
      id: 5, name: 'reveal-item-1', x: 0.52, y: 0.25, w: 0.43, h: 0.10,
      fill: 'DBEAFE', border: '3B82F6', borderPt: 2,
      paragraphs: [paraXml([runXml({ text: '2. Click 1 · Instant Appear step', font: 'Aptos', sizePt: 14, color: '0F172A', bold: true })])],
    }),
    shapeXml({
      id: 6, name: 'reveal-item-2a', x: 0.52, y: 0.36, w: 0.29, h: 0.10,
      fill: 'DCFCE7', border: '22C55E', borderPt: 2,
      paragraphs: [paraXml([runXml({ text: '3. Click 2 · 250 ms Fade', font: 'Aptos', sizePt: 14, color: '052E16', bold: true })])],
    }),
    shapeXml({
      id: 7, name: 'reveal-item-2b', x: 0.82, y: 0.36, w: 0.13, h: 0.10,
      fill: 'FEF08A', border: 'EAB308', borderPt: 2,
      paragraphs: [paraXml([runXml({ text: 'SYNC BADGE', font: 'Aptos', sizePt: 13, color: '422006', bold: true })], { align: 'ctr' })],
    }),
    shapeXml({
      id: 8, name: 'code-card', x: 0.05, y: 0.50, w: 0.26, h: 0.40,
      fill: '020617', border: '334155', borderPt: 2, anchor: 't', padPt: [10, 12, 10, 12],
      paragraphs: [
        'version: 1',
        'fps: 30',
        '# legacy_mode: true',
        'target_ms: 100',
        'blend: darken',
        'verify_timing: true',
      ].map(line => paraXml([runXml({ text: line, font: 'Consolas', sizePt: 11.5, color: line.startsWith('#') ? '94A3B8' : 'E2E8F0' })], { linePct: 145000 })),
    }),
    pictureXml({ id: 9, name: 'sharpness-image', rId: 'rId3', x: 0.325, y: 0.50, w: 0.225, h: 0.40 }),
    tableXml({
      id: 10, name: 'metrics-table', x: 0.57, y: 0.50, w: 0.38, h: 0.36,
      colFractions: [0.34, 0.36, 0.30],
      rows: [
        ['Check', 'Target', 'Bound'],
        ['Origin', 'Markers', '100 ms'],
        ['Reveal', 'Click 2', '250 ms'],
        ['AV Sync', 'Pip 15/45', '33.3 ms'],
      ],
    }),
  ], slide2Timing);

  const slide3Timing = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:video><p:cMediaNode vol="80000"><p:cTn id="2" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="3"/></p:tgtEl></p:cMediaNode></p:video></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;

  const slide3 = slideDocumentXml('av-calibration', [
    shapeXml({
      id: 2, name: 'slide3-title', x: 0.05, y: 0.03, w: 0.70, h: 0.08,
      fill: null, border: null, round: false, padPt: [0, 4, 0, 4],
      paragraphs: [paraXml([runXml({ text: '03 · Embedded A/V Sync & Frame-Stepper Calibration', font: 'Aptos', sizePt: 21, color: 'F8FAFC', bold: true })])],
    }),
    videoShapeXml({
      id: 3, name: 'av-sync', mediaRId: 'rId3', videoRId: 'rId4', posterRId: 'rId5',
      x: 0.15, y: 0.14, w: 0.70, h: 0.70,
    }),
    shapeXml({
      id: 4, name: 'av-caption', x: 0.15, y: 0.87, w: 0.68, h: 0.08,
      fill: '111827', border: '334155', borderPt: 1,
      paragraphs: [
        paraXml([runXml({ text: '60 frames · 2000 ms · White sync flash + 1 kHz audio pip at Frame 15 (500 ms) and Frame 45 (1500 ms).', font: 'Aptos', sizePt: 12.5, color: 'CBD5E1' })]),
      ],
    }),
  ], slide3Timing);

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="mp4" ContentType="video/mp4"/><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/><Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/slides/slide3.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/><Override PartName="/ppt/notesSlides/notesSlide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/><Override PartName="/ppt/notesSlides/notesSlide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/><Override PartName="/ppt/notesSlides/notesSlide3.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/><Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`;

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>SlideVideo Technical Reference &amp; Calibration Deck</dc:title><dc:subject>Technical testing and calibration reference deck for SlideVideo recorders, timing, overlays, and effects.</dc:subject><dc:creator>SlideVideo</dc:creator><cp:lastModifiedBy>SlideVideo</cp:lastModifiedBy><cp:revision>1</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2026-11-23T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-11-23T00:00:00Z</dcterms:modified></cp:coreProperties>`;

  const appXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><TotalTime>0</TotalTime><Words>0</Words><Application>Microsoft Office PowerPoint</Application><PresentationFormat>On-screen Show (16:9)</PresentationFormat><Paragraphs>0</Paragraphs><Slides>3</Slides><Notes>3</Notes><HiddenSlides>0</HiddenSlides><MMClips>1</MMClips><ScaleCrop>false</ScaleCrop><HeadingPairs><vt:vector size="6" baseType="variant"><vt:variant><vt:lpstr>Fonts Used</vt:lpstr></vt:variant><vt:variant><vt:i4>2</vt:i4></vt:variant><vt:variant><vt:lpstr>Theme</vt:lpstr></vt:variant><vt:variant><vt:i4>1</vt:i4></vt:variant><vt:variant><vt:lpstr>Slide Titles</vt:lpstr></vt:variant><vt:variant><vt:i4>3</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="6" baseType="lpstr"><vt:lpstr>Aptos</vt:lpstr><vt:lpstr>Consolas</vt:lpstr><vt:lpstr>Office Theme</vt:lpstr><vt:lpstr>geometry-and-nodes</vt:lpstr><vt:lpstr>text-reveals-detail</vt:lpstr><vt:lpstr>av-calibration</vt:lpstr></vt:vector></TitlesOfParts><LinksUpToDate>false</LinksUpToDate><SharedDoc>false</SharedDoc><HyperlinksChanged>false</HyperlinksChanged><AppVersion>16.0000</AppVersion></Properties>`;

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1" autoCompressPictures="0"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst><p:notesMasterIdLst><p:notesMasterId r:id="rId5"/></p:notesMasterIdLst><p:sldSz cx="${EMU_W}" cy="${EMU_H}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:defPPr><a:defRPr lang="en-US"/></a:defPPr><a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0" eaLnBrk="1" latinLnBrk="0" hangingPunct="1"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>`;

  const presentationRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide3.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/><Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/></Relationships>`;

  const slide1Rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/></Relationships>`;

  const slide2Rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/sharpness-grid.png"/></Relationships>`;

  const slide3Rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide3.xml"/><Relationship Id="rId3" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="../media/av-sync.mp4"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/video" Target="../media/av-sync.mp4"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/av-sync-poster.png"/></Relationships>`;

  const notesRels = idx => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${idx}.xml"/></Relationships>`;

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rootRels },
    { name: 'docProps/core.xml', data: coreXml },
    { name: 'docProps/app.xml', data: appXml },
    { name: 'ppt/presentation.xml', data: presentationXml },
    { name: 'ppt/_rels/presentation.xml.rels', data: presentationRels },
    { name: 'ppt/presProps.xml', data: boilerplate.get('ppt/presProps.xml') },
    { name: 'ppt/viewProps.xml', data: boilerplate.get('ppt/viewProps.xml') },
    { name: 'ppt/tableStyles.xml', data: boilerplate.get('ppt/tableStyles.xml') },
    { name: 'ppt/theme/theme1.xml', data: boilerplate.get('ppt/theme/theme1.xml') },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: boilerplate.get('ppt/slideMasters/slideMaster1.xml') },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: boilerplate.get('ppt/slideMasters/_rels/slideMaster1.xml.rels') },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: boilerplate.get('ppt/slideLayouts/slideLayout1.xml') },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: boilerplate.get('ppt/slideLayouts/_rels/slideLayout1.xml.rels') },
    { name: 'ppt/notesMasters/notesMaster1.xml', data: boilerplate.get('ppt/notesMasters/notesMaster1.xml') },
    { name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels', data: boilerplate.get('ppt/notesMasters/_rels/notesMaster1.xml.rels') },
    { name: 'ppt/slides/slide1.xml', data: slide1 },
    { name: 'ppt/slides/_rels/slide1.xml.rels', data: slide1Rels },
    { name: 'ppt/slides/slide2.xml', data: slide2 },
    { name: 'ppt/slides/_rels/slide2.xml.rels', data: slide2Rels },
    { name: 'ppt/slides/slide3.xml', data: slide3 },
    { name: 'ppt/slides/_rels/slide3.xml.rels', data: slide3Rels },
    { name: 'ppt/notesSlides/notesSlide1.xml', data: notesDocumentXml(1, 'Technical calibration slide 1: normalized [0,1] bounds, letterboxing, contrast swatches, square vs wide targets, connector lanes, and overlay safe zones.') },
    { name: 'ppt/notesSlides/_rels/notesSlide1.xml.rels', data: notesRels(1) },
    { name: 'ppt/notesSlides/notesSlide2.xml', data: notesDocumentXml(2, 'Technical calibration slide 2: editable prose with repeated words and wrapped phrases, Appear and Fade click groups, monospace block, 1:1 sharpness grating, and native 3x4 table.') },
    { name: 'ppt/notesSlides/_rels/notesSlide2.xml.rels', data: notesRels(2) },
    { name: 'ppt/notesSlides/notesSlide3.xml', data: notesDocumentXml(3, 'Technical calibration slide 3: embedded 2000 ms 60-frame AV sync MP4 with white flash and 1 kHz audio pip at Frame 15 (500 ms) and Frame 45 (1500 ms).') },
    { name: 'ppt/notesSlides/_rels/notesSlide3.xml.rels', data: notesRels(3) },
    { name: 'ppt/media/sharpness-grid.png', data: sharpnessPng, store: true },
    { name: 'ppt/media/av-sync-poster.png', data: videoPosterPng, store: true },
    { name: 'ppt/media/av-sync.mp4', data: videoMp4, store: true },
  ]);
}

await mkdir(publicDir, { recursive: true });

const sharpnessPng = renderSharpnessGrid();
await writeFile(join(publicDir, 'sharpness-grid.png'), sharpnessPng);

const badgePng = renderOverlayBadge();
await writeFile(join(publicDir, 'overlay-badge.png'), badgePng);

const mp4Path = join(publicDir, 'av-sync.mp4');
const videoPosterPng = await generateCalibrationVideo(mp4Path);
const videoMp4 = await readFile(mp4Path);

const boilerplate = readZipEntries(await readFile(join(root, '..', 'uno', 'slides.pptx')));
const pptxBytes = buildReferencePptx({ sharpnessPng, videoMp4, videoPosterPng, boilerplate });
await writeFile(join(root, 'slides.pptx'), pptxBytes);

const sha256 = buf => createHash('sha256').update(buf).digest('hex');
console.log(JSON.stringify({
  pptx: { file: 'slides.pptx', bytes: pptxBytes.length, sha256: sha256(pptxBytes) },
  av_sync: { file: 'public/av-sync.mp4', bytes: videoMp4.length, sha256: sha256(videoMp4) },
  sharpness: { file: 'public/sharpness-grid.png', bytes: sharpnessPng.length, sha256: sha256(sharpnessPng) },
  badge: { file: 'public/overlay-badge.png', bytes: badgePng.length, sha256: sha256(badgePng) },
}, null, 2));
