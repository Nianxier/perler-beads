/** 文字转图纸：把文字栅格化后量化成拼豆图纸（浏览器画布能力，小程序端不复用）。 */
import { createPattern, pixelsToPattern, type Pattern } from '@perler/core';

export interface TextToPatternOptions {
  /** 目标格数（宽），高度按文字宽高比自动 */
  width: number;
  paletteId?: string;
  bold?: boolean;
  /** 行距系数，默认 1.25 */
  lineHeight?: number;
}

export function textToPattern(text: string, options: TextToPatternOptions): Pattern {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0 || lines.every((l) => l.trim() === '')) {
    throw new Error('请输入文字');
  }
  const weight = options.bold === false ? 400 : 700;
  const fontFamily = 'system-ui, "Microsoft YaHei", sans-serif';
  const fontSize = 200;
  const padding = 24;
  const lineH = fontSize * (options.lineHeight ?? 1.25);

  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) throw new Error('无法创建画布');
  measure.font = `${weight} ${fontSize}px ${fontFamily}`;
  const widths = lines.map((l) => measure.measureText(l).width);
  const w = Math.ceil(Math.max(1, ...widths)) + padding * 2;
  const h = Math.ceil(lineH * lines.length) + padding * 2;

  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.fillText(l, padding, padding + lineH * i + lineH / 2);
  });

  const { data } = ctx.getImageData(0, 0, w, h);
  const targetW = Math.max(1, Math.round(options.width));
  const targetH = Math.max(1, Math.round((targetW * h) / w));
  return pixelsToPattern(data, w, h, {
    width: targetW,
    height: targetH,
    paletteId: options.paletteId,
    fit: 'contain',
    name: lines.join(' ').trim().slice(0, 20) || '文字图纸',
    // 抗锯齿边缘按较低阈值计入，笔画更连贯
    alphaThreshold: 64,
  });
}

export interface TextRegionOptions {
  /** 色卡下标（当前选中颜色），所有笔画统一用该色 */
  color: number;
  paletteId?: string;
  /** 放大倍数：每行文字的目标高度（格）= 8 × scale，默认 1 */
  scale?: number;
}

/** 文字区域：用系统字体（含中文）栅格化后裁剪到紧致包围盒，返回单色盖印区域。
 *  与 core makeTextRegion（内置 5×7 ASCII 点阵）的区别：支持中文/任意字符，且笔画更平滑。 */
export function textToRegion(text: string, options: TextRegionOptions): Pattern {
  const lines = text.split(/\r?\n/);
  if (lines.length === 0 || lines.every((l) => l.trim() === '')) {
    throw new Error('请输入文字');
  }
  const scale = Math.max(1, Math.round(options.scale ?? 1));
  const fontFamily = 'system-ui, "Microsoft YaHei", sans-serif';
  const fontSize = 100;
  const lineH = Math.round(fontSize * 1.2);
  const lineCells = 8 * scale;
  const pxPerCell = lineH / lineCells;

  const measure = document.createElement('canvas').getContext('2d');
  if (!measure) throw new Error('无法创建画布');
  measure.font = `700 ${fontSize}px ${fontFamily}`;
  const textW = Math.ceil(Math.max(1, ...lines.map((l) => measure.measureText(l).width)));
  const textH = lineH * lines.length;

  const cv = document.createElement('canvas');
  cv.width = textW;
  cv.height = textH;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, 0, lineH * i + lineH / 2));

  const { data } = ctx.getImageData(0, 0, textW, textH);
  const alpha = new Uint8Array(textW * textH);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];

  // 裁剪到笔画紧致包围盒（去掉行高/字距留白）
  const TH = 128;
  let x0 = textW;
  let y0 = textH;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < textH; y++) {
    for (let x = 0; x < textW; x++) {
      if (alpha[y * textW + x] >= TH) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) throw new Error('文字渲染失败');

  const bboxW = x1 - x0 + 1;
  const bboxH = y1 - y0 + 1;
  const targetW = Math.max(1, Math.round(bboxW / pxPerCell));
  const targetH = Math.max(1, Math.round(bboxH / pxPerCell));
  const region = createPattern(targetW, targetH, options.paletteId ?? 'mard-221');
  for (let cy = 0; cy < targetH; cy++) {
    for (let cx = 0; cx < targetW; cx++) {
      const px0 = Math.floor(x0 + cx * pxPerCell);
      const py0 = Math.floor(y0 + cy * pxPerCell);
      const px1 = Math.min(textW, Math.ceil(x0 + (cx + 1) * pxPerCell));
      const py1 = Math.min(textH, Math.ceil(y0 + (cy + 1) * pxPerCell));
      let hit = false;
      for (let py = py0; py < py1 && !hit; py++) {
        for (let px = px0; px < px1; px++) {
          if (alpha[py * textW + px] >= TH) {
            hit = true;
            break;
          }
        }
      }
      if (hit) region.grid[cy * targetW + cx] = options.color;
    }
  }
  return region;
}
