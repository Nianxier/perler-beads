/** 去背景：从图像边缘做洪水填充，把与背景色相近的连通区域置透明（alpha=0）。
 *  纯函数，无 DOM 依赖；原地修改 rgba 的 alpha 通道。 */
export interface RemoveBackgroundOptions {
  /** 容差 0-255（RGB 欧氏距离阈值，默认 48）：距离 ≤ 容差完全透明。 */
  tolerance?: number;
  /** 羽化 0-255（默认 0=硬边）：容差到「容差+羽化」之间线性过渡 alpha，边缘更柔和。 */
  feather?: number;
  /** 背景色 [r,g,b]（0-255）；缺省=四角像素平均色。 */
  background?: [number, number, number];
}

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, n));
}

/**
 * 把 rgba（行优先 srcWidth*srcHeight*4）中与背景连通的区域置透明（可选羽化）。
 * 算法：以四角平均色（或显式 background）为背景色，从所有边缘像素开始 4 连通洪水填充。
 * 传播判据 = RGB 欧氏距离 ≤ (tolerance + feather)；alpha = 距离 ≤ tolerance 时 0，
 * 距离在 (tolerance, tolerance+feather] 时线性渐变到 255（羽化）。
 * 只有与边缘连通的背景才会被去掉；被主体包围的“同色内洞”（如白衣服）会保留。
 */
export function removeBackground(
  rgba: Uint8Array | Uint8ClampedArray,
  srcWidth: number,
  srcHeight: number,
  options: RemoveBackgroundOptions = {},
): void {
  if (srcWidth < 1 || srcHeight < 1) return;
  if (rgba.length !== srcWidth * srcHeight * 4) {
    throw new Error(`像素长度不匹配: ${rgba.length} != ${srcWidth * srcHeight * 4}`);
  }
  const tolerance = clamp255(options.tolerance ?? 48);
  const feather = clamp255(options.feather ?? 0);
  const reach = tolerance + feather;

  let br: number;
  let bg: number;
  let bb: number;
  if (options.background) {
    [br, bg, bb] = options.background;
  } else {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    for (const [cx, cy] of [
      [0, 0],
      [srcWidth - 1, 0],
      [0, srcHeight - 1],
      [srcWidth - 1, srcHeight - 1],
    ] as Array<[number, number]>) {
      const o = (cy * srcWidth + cx) * 4;
      sr += rgba[o];
      sg += rgba[o + 1];
      sb += rgba[o + 2];
    }
    br = sr / 4;
    bg = sg / 4;
    bb = sb / 4;
  }

  const visited = new Uint8Array(srcWidth * srcHeight);
  const stack: number[] = [];

  const tryPush = (x: number, y: number): void => {
    if (x < 0 || x >= srcWidth || y < 0 || y >= srcHeight) return;
    const i = y * srcWidth + x;
    if (visited[i]) return;
    visited[i] = 1;
    const o = i * 4;
    const dr = rgba[o] - br;
    const dg = rgba[o + 1] - bg;
    const db = rgba[o + 2] - bb;
    const d2 = dr * dr + dg * dg + db * db;
    if (d2 <= reach * reach) {
      const dist = Math.sqrt(d2);
      if (dist <= tolerance) {
        rgba[o + 3] = 0;
      } else if (feather > 0) {
        rgba[o + 3] = Math.min(255, Math.round(((dist - tolerance) / feather) * 255));
      }
      stack.push(i);
    }
  };

  // 从所有边缘像素播种
  for (let x = 0; x < srcWidth; x++) {
    tryPush(x, 0);
    tryPush(x, srcHeight - 1);
  }
  for (let y = 0; y < srcHeight; y++) {
    tryPush(0, y);
    tryPush(srcWidth - 1, y);
  }

  while (stack.length > 0) {
    const i = stack.pop() as number;
    const x = i % srcWidth;
    const y = (i - x) / srcWidth;
    tryPush(x + 1, y);
    tryPush(x - 1, y);
    tryPush(x, y + 1);
    tryPush(x, y - 1);
  }
}
