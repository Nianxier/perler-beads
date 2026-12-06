/** 文件 IO：图片导入、JSON/CSV/施工图 PNG 导出、本地草稿。 */
import {
  applyFilter,
  getPalette,
  parsePattern,
  pixelsToPattern,
  removeBackground,
  serializePattern,
  splitByBoards,
  suggestMissingColors,
  usageStats,
  type FilterOptions,
  type MissingColorAdvice,
  type Palette,
  type Pattern,
  type QuantizeOptions,
} from '@perler/core';
import { contrastText } from './renderPattern';

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export interface ImportImageOptions {
  /** auto=按图片像素尺寸自适应画布；custom=指定格数把图片缩放进去 */
  sizeMode?: 'auto' | 'custom';
  /** custom 模式：目标格数（宽） */
  width?: number;
  /** 0 = 按宽度和原图比例自动算高度 */
  height?: number;
  fit?: 'contain' | 'stretch';
  /** Floyd-Steinberg 抖动 */
  dither?: boolean;
  /** 精细度：用色上限（0/不填 = 不限） */
  maxColors?: number;
  /** 仅用指定色下标集合出图（“我手头有的色号”）；不填=全色卡 */
  allowedIndices?: number[];
  /** auto 模式长边格数上限（默认 200） */
  autoMax?: number;
  /** 导入前先去背景（边缘洪水填充置透明） */
  removeBackground?: boolean;
  /** 去背景容差 0-255（RGB 欧氏距离，默认 48） */
  backgroundTolerance?: number;
  /** 去背景显式背景色 [r,g,b]；不填=四角平均色 */
  background?: [number, number, number];
  /** 去背景羽化 0-255（默认 0=硬边）：容差到「容差+羽化」之间线性过渡 alpha */
  feather?: number;
  /** 风格化滤镜（量化前预处理）：马赛克/卡通/铅笔画/灰度/复古 */
  filter?: FilterOptions;
}

/** 纯函数：按尺寸模式计算目标格数（可单测） */
export function computeImportSize(
  srcWidth: number,
  srcHeight: number,
  options: Pick<ImportImageOptions, 'sizeMode' | 'width' | 'height' | 'autoMax'>,
): { width: number; height: number; capped: boolean } {
  const autoMax = options.autoMax ?? 200;
  if ((options.sizeMode ?? 'custom') === 'auto') {
    const longest = Math.max(srcWidth, srcHeight);
    if (longest <= autoMax) {
      return { width: srcWidth, height: srcHeight, capped: false };
    }
    const k = autoMax / longest;
    return {
      width: Math.max(1, Math.round(srcWidth * k)),
      height: Math.max(1, Math.round(srcHeight * k)),
      capped: true,
    };
  }
  const width = Math.max(1, Math.round(options.width ?? 64));
  const height =
    options.height && options.height > 0
      ? Math.round(options.height)
      : Math.max(1, Math.round((width * srcHeight) / srcWidth));
  return { width, height, capped: false };
}

/** 图片文件 → RGBA 像素（浏览器内解码，不上传） */
export async function fileToRgba(
  file: File,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    const cv = document.createElement('canvas');
    cv.width = bitmap.width;
    cv.height = bitmap.height;
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error('无法创建画布');
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, cv.width, cv.height);
    return { data, width: cv.width, height: cv.height };
  } finally {
    bitmap.close();
  }
}

/** 按尺寸模式构建量化选项 */
function buildQuantizeOptions(
  srcWidth: number,
  srcHeight: number,
  fileName: string,
  options: ImportImageOptions,
): QuantizeOptions {
  const size = computeImportSize(srcWidth, srcHeight, options);
  return {
    width: size.width,
    height: size.height,
    fit: (options.sizeMode ?? 'custom') === 'auto' ? 'stretch' : (options.fit ?? 'contain'),
    dither: options.dither ?? false,
    maxColors: options.maxColors || undefined,
    allowedIndices: options.allowedIndices,
    name: fileName.replace(/\.[^.]+$/, ''),
  };
}

/** 若开启去背景，原地把连通背景置透明 */
function applyBackgroundRemoval(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: ImportImageOptions,
): void {
  if (options.removeBackground) {
    removeBackground(data, width, height, {
      tolerance: options.backgroundTolerance,
      background: options.background,
      feather: options.feather,
    });
  }
}

/** 若开启风格化滤镜，原地预处理像素（量化前） */
function applyImageFilters(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: ImportImageOptions,
): void {
  if (options.filter && options.filter.id && options.filter.id !== 'none') {
    applyFilter(data, width, height, options.filter);
  }
}

/** 图片文件 → 图纸（浏览器内解码，不上传） */
export async function imageFileToPattern(
  file: File,
  options: ImportImageOptions,
): Promise<Pattern> {
  const { data, width, height } = await fileToRgba(file);
  applyBackgroundRemoval(data, width, height, options);
  applyImageFilters(data, width, height, options);
  return pixelsToPattern(data, width, height, buildQuantizeOptions(width, height, file.name, options));
}

/** rgba → 图纸 + 缺色建议（不重复解码，供预览弹窗复用）。
 *  内部先拷贝一份像素再做去背景，避免污染调用方持有的原图像素（可多次换选项重算）。 */
export function rgbaToPatternWithAdvice(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  fileName: string,
  options: ImportImageOptions,
  ownedIndices?: number[],
): { pattern: Pattern; missing: MissingColorAdvice[] } {
  const work = new Uint8ClampedArray(data);
  applyBackgroundRemoval(work, width, height, options);
  applyImageFilters(work, width, height, options);
  const base = buildQuantizeOptions(width, height, fileName, options);
  if (ownedIndices && ownedIndices.length > 0) {
    const full = pixelsToPattern(work, width, height, { ...base, allowedIndices: undefined });
    const restricted = pixelsToPattern(work, width, height, { ...base, allowedIndices: ownedIndices });
    return { pattern: restricted, missing: suggestMissingColors(full, ownedIndices) };
  }
  return { pattern: pixelsToPattern(work, width, height, base), missing: [] };
}

/** 图片文件 → 图纸 + 缺色建议（“仅用我有的色号”场景）：
 *  ownedIndices 非空时，先按全色卡量化出“理想配色”，再仅用 ownedIndices 量化出实际图纸，
 *  并用 suggestMissingColors 对比出缺色清单。 */
export async function imageFileToPatternWithAdvice(
  file: File,
  options: ImportImageOptions,
  ownedIndices?: number[],
): Promise<{ pattern: Pattern; missing: MissingColorAdvice[] }> {
  const { data, width, height } = await fileToRgba(file);
  return rgbaToPatternWithAdvice(data, width, height, file.name, options, ownedIndices);
}

export function exportJson(pattern: Pattern): void {
  downloadBlob(
    new Blob([serializePattern(pattern)], { type: 'application/json' }),
    `${pattern.name || '拼豆图纸'}.json`,
  );
}

export async function openJsonFile(file: File): Promise<Pattern> {
  return parsePattern(await file.text());
}

export function exportCsv(pattern: Pattern, palette?: Palette): void {
  const pal = palette ?? getPalette(pattern.paletteId);
  const rows: string[][] = [['色号', '颜色', '数量']];
  for (const u of usageStats(pattern, pal)) {
    rows.push([u.code, u.hex, String(u.count)]);
  }
  // BOM：让 Excel 正确识别 UTF-8 中文
  const csv = '\uFEFF' + rows.map((r) => r.join(',')).join('\r\n');
  downloadBlob(new Blob([csv], { type: 'text/csv' }), `${pattern.name || '拼豆图纸'}-用量.csv`);
}

/** 施工图 PNG：色块 + 逐格色号 + 每 5 格坐标标记 + 标题栏 */
function buildConstructionCanvas(
  pattern: Pattern,
  palette: Palette | undefined,
  cellSize: number,
  subtitle = '',
  coord: { x: number; y: number } = { x: 0, y: 0 },
  highlight: number | null = null,
): HTMLCanvasElement {
  const pal = palette ?? getPalette(pattern.paletteId);
  const usage = usageStats(pattern, pal);
  const shown = highlight != null ? usage.filter((u) => u.index === highlight) : usage;
  const total = usage.reduce((n, u) => n + u.count, 0);
  const margin = 44;
  const headerH = subtitle ? 80 : 56;
  const gridW = pattern.width * cellSize;
  const legendW = Math.max(gridW, 4 * 170);
  const chipW = 72;
  const chipH = 30;
  const chipGap = 4;
  const legendCols = Math.max(4, Math.floor(legendW / (chipW + chipGap)));
  const legendRows = Math.max(1, Math.ceil(shown.length / legendCols));
  const legendH = 52 + legendRows * (chipH + chipGap);
  const w = legendW + margin * 2;
  const h = headerH + margin + pattern.height * cellSize + legendH + margin;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  // 标题栏
  ctx.fillStyle = '#1F2329';
  ctx.font = '600 18px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(
    `${pattern.name || '拼豆图纸'} · ${pal.name} · ${pattern.width}×${pattern.height} · 共 ${total} 颗`,
    margin,
    subtitle ? 30 : headerH - 16,
  );
  if (subtitle) {
    ctx.fillStyle = '#6B7280';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText(subtitle, margin, 56);
  }

  const ox = margin;
  const oy = headerH + margin;

  // 色块 + 色号
  for (let y = 0; y < pattern.height; y++) {
    for (let x = 0; x < pattern.width; x++) {
      const v = pattern.grid[y * pattern.width + x];
      const px = ox + x * cellSize;
      const py = oy + y * cellSize;
      if (v === -1) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(px, py, cellSize, cellSize);
      } else {
        const dimmed = highlight != null && v !== highlight;
        const hex = pal.colors[v]?.hex ?? '#FF00FF';
        ctx.fillStyle = dimmed ? '#E8EAEE' : hex;
        ctx.fillRect(px, py, cellSize, cellSize);
        if (cellSize >= 16 && !dimmed) {
          ctx.fillStyle = contrastText(hex);
          ctx.font = `500 ${Math.floor(cellSize * 0.36)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pal.colors[v]?.code ?? '?', px + cellSize / 2, py + cellSize / 2);
        }
      }
    }
  }

  // 网格线
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#C9CFD8';
  for (let x = 0; x <= pattern.width; x++) {
    ctx.beginPath();
    const px = Math.round(ox + x * cellSize) + 0.5;
    ctx.moveTo(px, oy);
    ctx.lineTo(px, oy + pattern.height * cellSize);
    ctx.stroke();
  }
  for (let y = 0; y <= pattern.height; y++) {
    ctx.beginPath();
    const py = Math.round(oy + y * cellSize) + 0.5;
    ctx.moveTo(ox, py);
    ctx.lineTo(ox + pattern.width * cellSize, py);
    ctx.stroke();
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#6B7280';
  ctx.strokeRect(ox, oy, pattern.width * cellSize, pattern.height * cellSize);

  // 坐标标记（每 5 格；coord 为全局偏移，分板图纸显示全局行列号）
  ctx.fillStyle = '#4B5563';
  ctx.font = '500 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let x = 0; x < pattern.width; x += 5) {
    ctx.fillText(String(x + 1 + coord.x), ox + (x + 0.5) * cellSize, oy - 14);
  }
  ctx.textAlign = 'right';
  for (let y = 0; y < pattern.height; y += 5) {
    ctx.fillText(String(y + 1 + coord.y), ox - 10, oy + (y + 0.5) * cellSize);
  }

  // 行分组编号（每 5 行一组，右侧编号片，方便分段拼）
  if (pattern.height >= 10) {
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = 0; y < pattern.height; y += 5) {
      const endY = Math.min(y + 5, pattern.height);
      const gIdx = Math.floor((y + coord.y) / 5) + 1;
      const cx = ox + pattern.width * cellSize + 10;
      const cy = oy + ((y + endY) / 2) * cellSize;
      ctx.fillStyle = '#6B7280';
      ctx.fillRect(cx, cy - 10, 22, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(String(gIdx), cx + 11, cy);
    }
  }

  // 用量图例：紧凑色片（色号 + 数量堆叠在色片内，多列排布，省空间）
  const legendTop = oy + pattern.height * cellSize + 34;
  ctx.fillStyle = '#1F2329';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`用量明细（共 ${total} 颗 · ${shown.length} 种颜色）`, ox, legendTop);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  shown.forEach((u, i) => {
    const cx = ox + (i % legendCols) * (chipW + chipGap);
    const cy = legendTop + 22 + Math.floor(i / legendCols) * (chipH + chipGap);
    ctx.fillStyle = u.hex;
    ctx.fillRect(cx, cy, chipW, chipH);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.strokeRect(cx + 0.5, cy + 0.5, chipW - 1, chipH - 1);
    ctx.fillStyle = contrastText(u.hex);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText(u.code, cx + chipW / 2, cy + chipH / 2 - 7);
    ctx.fillText(`× ${u.count}`, cx + chipW / 2, cy + chipH / 2 + 8);
  });

  return cv;
}

export function exportConstructionPng(pattern: Pattern, palette?: Palette, cellSize = 28): void {
  const cv = buildConstructionCanvas(pattern, palette, cellSize);
  cv.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${pattern.name || '拼豆图纸'}-施工图.png`);
  }, 'image/png');
}

/** 分板导出：按底板（29×29 / 52×52）拆成多张施工图 PNG，每张标注全局位置 */
export function exportBoardSheets(pattern: Pattern, palette?: Palette, boardSize = 29): void {
  const pal = palette ?? getPalette(pattern.paletteId);
  const sheets = splitByBoards(pattern, boardSize);
  for (const s of sheets) {
    const sub: Pattern = {
      schema: 'perler-pattern',
      version: 1,
      name: `${pattern.name || '拼豆图纸'}·板${s.boardY + 1}-${s.boardX + 1}`,
      paletteId: pattern.paletteId,
      width: s.width,
      height: s.height,
      grid: s.grid,
    };
    const x0 = s.srcX + 1;
    const x1 = s.srcX + s.width;
    const y0 = s.srcY + 1;
    const y1 = s.srcY + s.height;
    const subtitle = `整图位置：第 ${s.boardY + 1} 行 第 ${s.boardX + 1} 列（全局列 ${x0}~${x1}、行 ${y0}~${y1}） · 共 ${sheets.length} 块板`;
    const cv = buildConstructionCanvas(sub, pal, 28, subtitle, { x: s.srcX, y: s.srcY });
    cv.toBlob((blob) => {
      if (blob) {
        downloadBlob(blob, `${pattern.name || '拼豆图纸'}-板${s.boardY + 1}-${s.boardX + 1}.png`);
      }
    }, 'image/png');
  }
}

/** 拼板总览图：多底板时导出板位示意图（每块板缩略图 + 全局位置标注） */
export function exportBoardOverview(pattern: Pattern, palette?: Palette, boardSize = 29): void {
  const pal = palette ?? getPalette(pattern.paletteId);
  const sheets = splitByBoards(pattern, boardSize);
  const cols = Math.ceil(pattern.width / boardSize);
  const rows = Math.ceil(pattern.height / boardSize);
  const boxW = 150;
  const boxH = 132;
  const gap = 12;
  const margin = 36;
  const headerH = 50;
  const w = margin * 2 + cols * boxW + (cols - 1) * gap;
  const h = headerH + margin + rows * boxH + (rows - 1) * gap + margin;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1F2329';
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(
    `${pattern.name || '拼豆图纸'} · 拼板总览 ${rows}×${cols}=${sheets.length} 块 · 底板 ${boardSize}×${boardSize}`,
    margin,
    headerH - 14,
  );

  for (const s of sheets) {
    const bx = margin + s.boardX * (boxW + gap);
    const by = headerH + margin + s.boardY * (boxH + gap);
    // 缩略图
    const cell = Math.min((boxW - 16) / s.width, (boxH - 42) / s.height);
    const tx = bx + (boxW - s.width * cell) / 2;
    const ty = by + 8;
    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        const v = s.grid[y * s.width + x];
        ctx.fillStyle = v === -1 ? '#F3F4F6' : (pal.colors[v] ? pal.colors[v].hex : '#FF00FF');
        ctx.fillRect(tx + x * cell, ty + y * cell, cell + 0.4, cell + 0.4);
      }
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#C9CFD8';
    ctx.strokeRect(tx, ty, s.width * cell, s.height * cell);
    // 标注
    ctx.fillStyle = '#1F2329';
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`板 ${s.boardY + 1}-${s.boardX + 1}`, bx + boxW / 2, by + boxH - 26);
    ctx.fillStyle = '#6B7280';
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.fillText(
      `列 ${s.srcX + 1}~${s.srcX + s.width} · 行 ${s.srcY + 1}~${s.srcY + s.height}`,
      bx + boxW / 2,
      by + boxH - 11,
    );
  }

  cv.toBlob((blob) => {
    if (blob) downloadBlob(blob, `${pattern.name || '拼豆图纸'}-拼板总览.png`);
  }, 'image/png');
}

/** PDF 页规划（纯函数，可单测）：总图页 + 每色一页分色施工页 */
export function planPdfPages(
  pattern: Pattern,
  palette?: Palette,
): Array<{ type: 'overview' } | { type: 'color'; index: number; code: string; count: number }> {
  const pal = palette ?? getPalette(pattern.paletteId);
  return [
    { type: 'overview' },
    ...usageStats(pattern, pal).map((u) => ({
      type: 'color' as const,
      index: u.index,
      code: u.code,
      count: u.count,
    })),
  ];
}

/** 导出 PDF：第 1 页施工总图，后续每色一页（该色高亮 + 色号数量） */
export async function exportPdf(pattern: Pattern, palette?: Palette): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const pal = palette ?? getPalette(pattern.paletteId);
  const pages = planPdfPages(pattern, pal);
  const landscape = pattern.width >= pattern.height;
  const orient = landscape ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: orient });

  const addCanvas = (cv: HTMLCanvasElement, first: boolean): void => {
    if (!first) pdf.addPage('a4', orient);
    const pw = landscape ? 297 : 210;
    const ph = landscape ? 210 : 297;
    const margin = 10;
    const k = Math.min((pw - margin * 2) / cv.width, (ph - margin * 2) / cv.height);
    const w = cv.width * k;
    const h = cv.height * k;
    pdf.addImage(cv.toDataURL('image/png'), 'PNG', (pw - w) / 2, (ph - h) / 2, w, h);
  };

  let first = true;
  let colorSeq = 0;
  const colorTotal = pages.filter((p) => p.type === 'color').length;
  for (const page of pages) {
    if (page.type === 'overview') {
      addCanvas(buildConstructionCanvas(pattern, pal, 28), first);
    } else {
      colorSeq += 1;
      const subtitle = `分色施工页：${page.code} ${pal.colors[page.index]?.hex ?? ''} · ${page.count} 格（第 ${colorSeq}/${colorTotal} 色）`;
      addCanvas(
        buildConstructionCanvas(pattern, pal, 28, subtitle, { x: 0, y: 0 }, page.index),
        first,
      );
    }
    first = false;
  }
  pdf.save(`${pattern.name || '拼豆图纸'}-施工图.pdf`);
}

const DRAFT_KEY = 'perler.web.draft';

export function saveDraft(pattern: Pattern): void {
  localStorage.setItem(DRAFT_KEY, serializePattern(pattern));
}

export function loadDraft(): Pattern | null {
  const raw = localStorage.getItem(DRAFT_KEY);
  if (!raw) return null;
  return parsePattern(raw);
}
