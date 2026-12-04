"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createPattern = createPattern;
exports.cellIndex = cellIndex;
exports.inBounds = inBounds;
exports.getCell = getCell;
exports.setCell = setCell;
exports.floodFill = floodFill;
exports.usageStats = usageStats;
exports.colorSteps = colorSteps;
exports.suggestMissingColors = suggestMissingColors;
exports.serializePattern = serializePattern;
exports.resizePattern = resizePattern;
exports.extractRegion = extractRegion;
exports.stampRegion = stampRegion;
exports.scalePattern = scalePattern;
exports.mergeSimilarColors = mergeSimilarColors;
exports.splitByBoards = splitByBoards;
exports.transformPattern = transformPattern;
exports.replaceColor = replaceColor;
exports.convertPatternPalette = convertPatternPalette;
exports.parsePattern = parsePattern;
/** 图纸模型操作：创建/读写格子/填充/用量统计/跟拼分色/序列化。 */
const types_js_1 = require("./types.js");
const palette_js_1 = require("./palette.js");
const color_js_1 = require("./color.js");
function createPattern(width, height, paletteId = 'mard-221', name = '未命名') {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new Error('图纸尺寸必须是正整数');
    }
    // 校验色卡存在
    (0, palette_js_1.getPalette)(paletteId);
    return {
        schema: 'perler-pattern',
        version: 1,
        name,
        paletteId,
        width,
        height,
        grid: new Array(width * height).fill(types_js_1.EMPTY),
    };
}
function cellIndex(p, x, y) {
    return y * p.width + x;
}
function inBounds(p, x, y) {
    return x >= 0 && y >= 0 && x < p.width && y < p.height;
}
function getCell(p, x, y) {
    return inBounds(p, x, y) ? p.grid[cellIndex(p, x, y)] : types_js_1.EMPTY;
}
function setCell(p, x, y, color) {
    if (!inBounds(p, x, y))
        return;
    if (color !== types_js_1.EMPTY && (!Number.isInteger(color) || color < 0)) {
        throw new Error(`非法颜色下标: ${color}`);
    }
    p.grid[cellIndex(p, x, y)] = color;
}
/** 四向洪泛填充，返回填充格数 */
function floodFill(p, x, y, color) {
    if (!inBounds(p, x, y))
        return 0;
    const target = p.grid[cellIndex(p, x, y)];
    if (target === color)
        return 0;
    const stack = [[x, y]];
    let filled = 0;
    while (stack.length > 0) {
        const [cx, cy] = stack.pop();
        if (!inBounds(p, cx, cy))
            continue;
        const i = cellIndex(p, cx, cy);
        if (p.grid[i] !== target)
            continue;
        p.grid[i] = color;
        filled++;
        stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    return filled;
}
/** 各颜色用量统计（按数量降序） */
function usageStats(p, palette) {
    const pal = palette ?? (0, palette_js_1.getPalette)(p.paletteId);
    const counts = new Map();
    for (const v of p.grid) {
        if (v === types_js_1.EMPTY)
            continue;
        counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([index, count]) => ({
        index,
        code: pal.colors[index]?.code ?? `#${index}`,
        hex: pal.colors[index]?.hex ?? '#000000',
        count,
    }));
}
/** 跟拼模式：按颜色分组出步骤（按数量降序） */
function colorSteps(p, palette) {
    const pal = palette ?? (0, palette_js_1.getPalette)(p.paletteId);
    const cells = new Map();
    for (let y = 0; y < p.height; y++) {
        for (let x = 0; x < p.width; x++) {
            const v = p.grid[cellIndex(p, x, y)];
            if (v === types_js_1.EMPTY)
                continue;
            let arr = cells.get(v);
            if (!arr) {
                arr = [];
                cells.set(v, arr);
            }
            arr.push([x, y]);
        }
    }
    return [...cells.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .map(([index, list]) => ({
        index,
        code: pal.colors[index]?.code ?? `#${index}`,
        hex: pal.colors[index]?.hex ?? '#000000',
        cells: list,
    }));
}
/** 计算缺色建议：ownedIndices 为你拥有的色下标集合（同一色卡内），
 *  图里用到的每种非拥有色，给出最近的手头替代色及色差。 */
function suggestMissingColors(p, ownedIndices) {
    if (ownedIndices.length === 0)
        throw new Error('拥有的色号集合不能为空');
    const pal = (0, palette_js_1.getPalette)(p.paletteId);
    const owned = new Set(ownedIndices);
    return usageStats(p, pal)
        .filter((u) => !owned.has(u.index))
        .map((u) => {
        const [r, g, b] = (0, color_js_1.hexToRgb)(u.hex);
        const sub = (0, palette_js_1.nearestColorIndexInSet)(pal, r, g, b, ownedIndices);
        const subColor = pal.colors[sub];
        const [sr, sg, sb] = (0, color_js_1.hexToRgb)(subColor.hex);
        const delta = (0, color_js_1.deltaEOK)((0, color_js_1.rgbToOklab)(r, g, b), (0, color_js_1.rgbToOklab)(sr, sg, sb));
        return {
            index: u.index,
            code: u.code,
            hex: u.hex,
            count: u.count,
            substituteIndex: sub,
            substituteCode: subColor.code,
            substituteHex: subColor.hex,
            delta,
        };
    });
}
function serializePattern(p) {
    return JSON.stringify(p);
}
/** 调整图纸大小并保留内容：原内容按 (offsetX, offsetY) 平移拷入新图纸；
 *  offset 为负表示向左/上裁剪，超出新边界的部分丢弃。 */
function resizePattern(p, width, height, offsetX = 0, offsetY = 0) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new Error('图纸尺寸必须是正整数');
    }
    const next = createPattern(width, height, p.paletteId, p.name);
    for (let y = 0; y < p.height; y++) {
        const ny = y + offsetY;
        if (ny < 0 || ny >= height)
            continue;
        for (let x = 0; x < p.width; x++) {
            const nx = x + offsetX;
            if (nx < 0 || nx >= width)
                continue;
            const v = p.grid[y * p.width + x];
            if (v !== types_js_1.EMPTY)
                next.grid[ny * width + nx] = v;
        }
    }
    return next;
}
/** 提取区域为小图纸（区域越界部分留空） */
function extractRegion(p, rect) {
    if (rect.w < 1 || rect.h < 1)
        throw new Error('选区尺寸无效');
    const next = createPattern(rect.w, rect.h, p.paletteId, p.name);
    for (let y = 0; y < rect.h; y++) {
        for (let x = 0; x < rect.w; x++) {
            const sx = rect.x + x;
            const sy = rect.y + y;
            if (sx < 0 || sy < 0 || sx >= p.width || sy >= p.height)
                continue;
            next.grid[y * rect.w + x] = p.grid[sy * p.width + sx];
        }
    }
    return next;
}
/** 把区域盖印到图纸 (x,y)：replace=全覆盖；merge=空格不覆盖。越界部分裁掉 */
function stampRegion(p, region, x, y, mode = 'replace') {
    const next = { ...p, grid: [...p.grid] };
    for (let ry = 0; ry < region.height; ry++) {
        for (let rx = 0; rx < region.width; rx++) {
            const tx = x + rx;
            const ty = y + ry;
            if (tx < 0 || ty < 0 || tx >= p.width || ty >= p.height)
                continue;
            const v = region.grid[ry * region.width + rx];
            if (mode === 'merge' && v === types_js_1.EMPTY)
                continue;
            next.grid[ty * p.width + tx] = v;
        }
    }
    return next;
}
/** 缩放图纸内容到新尺寸：放大=最近邻复制铺开；缩小=面积平均降采样（避免丢细节） */
function scalePattern(p, width, height) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
        throw new Error('图纸尺寸必须是正整数');
    }
    const next = createPattern(width, height, p.paletteId, p.name);
    if (width >= p.width && height >= p.height) {
        // 放大：最近邻
        for (let y = 0; y < height; y++) {
            const sy = Math.min(p.height - 1, Math.floor(((y + 0.5) * p.height) / height));
            for (let x = 0; x < width; x++) {
                const sx = Math.min(p.width - 1, Math.floor(((x + 0.5) * p.width) / width));
                next.grid[y * width + x] = p.grid[sy * p.width + sx];
            }
        }
        return next;
    }
    // 缩小：把每个目标格覆盖的源格颜色做面积平均，再映射到色卡最近色
    const pal = (0, palette_js_1.getPalette)(p.paletteId);
    for (let y = 0; y < height; y++) {
        const sy0 = Math.floor((y * p.height) / height);
        const sy1 = Math.max(sy0 + 1, Math.ceil(((y + 1) * p.height) / height));
        for (let x = 0; x < width; x++) {
            const sx0 = Math.floor((x * p.width) / width);
            const sx1 = Math.max(sx0 + 1, Math.ceil(((x + 1) * p.width) / width));
            let r = 0;
            let g = 0;
            let b = 0;
            let n = 0;
            for (let sy = sy0; sy < sy1; sy++) {
                for (let sx = sx0; sx < sx1; sx++) {
                    const v = p.grid[sy * p.width + sx];
                    if (v === types_js_1.EMPTY)
                        continue;
                    const [pr, pg, pb] = (0, color_js_1.hexToRgb)(pal.colors[v].hex);
                    r += pr;
                    g += pg;
                    b += pb;
                    n++;
                }
            }
            if (n === 0)
                continue;
            next.grid[y * width + x] = (0, palette_js_1.nearestColorIndex)(pal, Math.round(r / n), Math.round(g / n), Math.round(b / n));
        }
    }
    return next;
}
/** 合并类似色（精细度）：按用量保留 maxColors 个代表色，其余并入色差最近的代表色。
 *  色号始终是色卡中的真实豆色；返回新图纸。 */
function mergeSimilarColors(p, maxColors) {
    if (!Number.isInteger(maxColors) || maxColors < 1) {
        throw new Error('颜色数上限必须是正整数');
    }
    const pal = (0, palette_js_1.getPalette)(p.paletteId);
    const counts = new Map();
    for (const v of p.grid) {
        if (v !== types_js_1.EMPTY)
            counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    if (counts.size <= maxColors)
        return { ...p, grid: [...p.grid] };
    // 用量降序取前 N 个作代表色
    const seeds = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxColors)
        .map((e) => e[0]);
    const remap = new Map();
    for (const idx of counts.keys()) {
        if (seeds.includes(idx)) {
            remap.set(idx, idx);
            continue;
        }
        const [r, g, b] = (0, color_js_1.hexToRgb)(pal.colors[idx].hex);
        remap.set(idx, (0, palette_js_1.nearestColorIndexInSet)(pal, r, g, b, seeds));
    }
    const next = createPattern(p.width, p.height, p.paletteId, p.name);
    for (let i = 0; i < p.grid.length; i++) {
        const v = p.grid[i];
        next.grid[i] = v === types_js_1.EMPTY ? types_js_1.EMPTY : (remap.get(v) ?? v);
    }
    return next;
}
/** 按底板尺寸拆分图纸（左上为原点，行优先），用于多板拼接打印 */
function splitByBoards(p, boardSize) {
    if (!Number.isInteger(boardSize) || boardSize < 1) {
        throw new Error('底板尺寸必须是正整数');
    }
    const sheets = [];
    const cols = Math.ceil(p.width / boardSize);
    const rows = Math.ceil(p.height / boardSize);
    for (let br = 0; br < rows; br++) {
        for (let bc = 0; bc < cols; bc++) {
            const srcX = bc * boardSize;
            const srcY = br * boardSize;
            const width = Math.min(boardSize, p.width - srcX);
            const height = Math.min(boardSize, p.height - srcY);
            const grid = new Array(width * height).fill(types_js_1.EMPTY);
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    grid[y * width + x] = p.grid[(srcY + y) * p.width + (srcX + x)];
                }
            }
            sheets.push({ boardX: bc, boardY: br, srcX, srcY, width, height, grid });
        }
    }
    return sheets;
}
/** 镜像 / 旋转（90°），返回新图纸；rotate 时宽高互换 */
function transformPattern(p, op) {
    const rotate = op === 'rotateCW' || op === 'rotateCCW';
    const w = rotate ? p.height : p.width;
    const h = rotate ? p.width : p.height;
    const next = createPattern(w, h, p.paletteId, p.name);
    for (let y = 0; y < p.height; y++) {
        for (let x = 0; x < p.width; x++) {
            const v = p.grid[y * p.width + x];
            if (v === types_js_1.EMPTY)
                continue;
            let nx = x;
            let ny = y;
            switch (op) {
                case 'flipH':
                    nx = p.width - 1 - x;
                    break;
                case 'flipV':
                    ny = p.height - 1 - y;
                    break;
                case 'rotateCW':
                    nx = p.height - 1 - y;
                    ny = x;
                    break;
                case 'rotateCCW':
                    nx = y;
                    ny = p.width - 1 - x;
                    break;
            }
            next.grid[ny * w + nx] = v;
        }
    }
    return next;
}
/** 批量换色：把 fromIdx 位置全部替换为 toIdx，返回新图纸 */
function replaceColor(p, fromIdx, toIdx) {
    const next = createPattern(p.width, p.height, p.paletteId, p.name);
    for (let i = 0; i < p.grid.length; i++) {
        next.grid[i] = p.grid[i] === fromIdx ? toIdx : p.grid[i];
    }
    return next;
}
/** 换色卡（近似换色）：源色 HEX 在目标色卡里取最近色，返回转换后的新图纸 */
function convertPatternPalette(p, targetPaletteId) {
    const target = (0, palette_js_1.getPalette)(targetPaletteId);
    const source = (0, palette_js_1.getPalette)(p.paletteId);
    const map = source.colors.map((c) => {
        const [r, g, b] = (0, color_js_1.hexToRgb)(c.hex);
        return (0, palette_js_1.nearestColorIndex)(target, r, g, b);
    });
    const next = createPattern(p.width, p.height, target.id, p.name);
    for (let i = 0; i < p.grid.length; i++) {
        const v = p.grid[i];
        if (v !== types_js_1.EMPTY)
            next.grid[i] = map[v] ?? types_js_1.EMPTY;
    }
    return next;
}
function parsePattern(json) {
    let raw;
    try {
        raw = JSON.parse(json);
    }
    catch {
        throw new Error('图纸 JSON 解析失败');
    }
    const p = raw;
    if (p?.schema !== 'perler-pattern')
        throw new Error('不是 perler-pattern 图纸文件');
    if (p.version !== 1)
        throw new Error(`不支持的图纸版本: ${p.version}`);
    if (!Number.isInteger(p.width) || !Number.isInteger(p.height) || p.width < 1 || p.height < 1) {
        throw new Error('图纸尺寸无效');
    }
    if (!Array.isArray(p.grid) || p.grid.length !== p.width * p.height) {
        throw new Error('图纸网格数据损坏');
    }
    if (typeof p.paletteId !== 'string')
        throw new Error('图纸缺少色卡标识');
    for (const v of p.grid) {
        if (!Number.isInteger(v) || v < types_js_1.EMPTY)
            throw new Error('图纸网格含非法值');
    }
    return {
        schema: 'perler-pattern',
        version: 1,
        name: typeof p.name === 'string' ? p.name : '未命名',
        paletteId: p.paletteId,
        width: p.width,
        height: p.height,
        grid: [...p.grid],
    };
}
