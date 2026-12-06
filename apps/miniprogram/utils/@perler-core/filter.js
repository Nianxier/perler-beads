"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyGrayscale = applyGrayscale;
exports.applySepia = applySepia;
exports.applyPosterize = applyPosterize;
exports.applyMosaic = applyMosaic;
exports.applySketch = applySketch;
exports.applyFilter = applyFilter;
function assertSize(rgba, w, h) {
    if (w < 1 || h < 1)
        return;
    if (rgba.length !== w * h * 4) {
        throw new Error(`像素长度不匹配: ${rgba.length} != ${w * h * 4}`);
    }
}
/** 灰度：RGB 置为亮度（保留 alpha） */
function applyGrayscale(rgba, w, h) {
    assertSize(rgba, w, h);
    for (let i = 0; i < w * h; i++) {
        const o = i * 4;
        const l = Math.round(0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]);
        rgba[o] = l;
        rgba[o + 1] = l;
        rgba[o + 2] = l;
    }
}
/** 复古/怀旧：sepia 色调（保留 alpha） */
function applySepia(rgba, w, h) {
    assertSize(rgba, w, h);
    for (let i = 0; i < w * h; i++) {
        const o = i * 4;
        const r = rgba[o];
        const g = rgba[o + 1];
        const b = rgba[o + 2];
        rgba[o] = Math.min(255, 0.393 * r + 0.769 * g + 0.189 * b);
        rgba[o + 1] = Math.min(255, 0.349 * r + 0.686 * g + 0.168 * b);
        rgba[o + 2] = Math.min(255, 0.272 * r + 0.534 * g + 0.131 * b);
    }
}
/** 卡通：把每通道量化到 levels 阶（拍平渐变，保留 alpha） */
function applyPosterize(rgba, w, h, levels = 6) {
    assertSize(rgba, w, h);
    const lv = Math.max(2, Math.min(32, Math.round(levels)));
    const step = 255 / (lv - 1);
    for (let i = 0; i < w * h; i++) {
        const o = i * 4;
        rgba[o] = Math.round(Math.round((rgba[o] / 255) * (lv - 1)) * step);
        rgba[o + 1] = Math.round(Math.round((rgba[o + 1] / 255) * (lv - 1)) * step);
        rgba[o + 2] = Math.round(Math.round((rgba[o + 2] / 255) * (lv - 1)) * step);
    }
}
/** 马赛克/像素化：按 block×block 分块，取块内不透明像素平均色铺满整块。
 *  块内不透明像素不足一半则该块整体置透明（保留背景挖空）。 */
function applyMosaic(rgba, w, h, block = 8) {
    assertSize(rgba, w, h);
    const bs = Math.max(2, Math.min(64, Math.round(block)));
    for (let by = 0; by < h; by += bs) {
        const bh = Math.min(bs, h - by);
        for (let bx = 0; bx < w; bx += bs) {
            const bw = Math.min(bs, w - bx);
            let sr = 0;
            let sg = 0;
            let sb = 0;
            let cnt = 0;
            for (let y = by; y < by + bh; y++) {
                for (let x = bx; x < bx + bw; x++) {
                    const o = (y * w + x) * 4;
                    if (rgba[o + 3] > 128) {
                        sr += rgba[o];
                        sg += rgba[o + 1];
                        sb += rgba[o + 2];
                        cnt += 1;
                    }
                }
            }
            const opaque = cnt > (bw * bh) / 2;
            const ar = cnt > 0 ? Math.round(sr / cnt) : 255;
            const ag = cnt > 0 ? Math.round(sg / cnt) : 255;
            const ab = cnt > 0 ? Math.round(sb / cnt) : 255;
            for (let y = by; y < by + bh; y++) {
                for (let x = bx; x < bx + bw; x++) {
                    const o = (y * w + x) * 4;
                    if (opaque) {
                        rgba[o] = ar;
                        rgba[o + 1] = ag;
                        rgba[o + 2] = ab;
                        rgba[o + 3] = 255;
                    }
                    else {
                        rgba[o + 3] = 0;
                    }
                }
            }
        }
    }
}
/** 铅笔画/线稿：对亮度做 Sobel 边缘检测，边缘处画黑线，其余置透明。
 *  只在不透明（alpha>128）像素上出线，避免在已去背景的透明区画出杂线。 */
function applySketch(rgba, w, h, threshold = 80) {
    assertSize(rgba, w, h);
    if (w < 3 || h < 3)
        return;
    const n = w * h;
    const lum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const o = i * 4;
        lum[i] = 0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2];
    }
    const th = Math.max(0, threshold);
    const emit = (x, y, mag) => {
        const o = (y * w + x) * 4;
        if (mag >= th && rgba[o + 3] > 128) {
            rgba[o] = 0;
            rgba[o + 1] = 0;
            rgba[o + 2] = 0;
            rgba[o + 3] = 255;
        }
        else {
            rgba[o + 3] = 0;
        }
    };
    // 边缘一圈置透明
    for (let x = 0; x < w; x++) {
        rgba[x * 4 + 3] = 0;
        rgba[((h - 1) * w + x) * 4 + 3] = 0;
    }
    for (let y = 0; y < h; y++) {
        rgba[(y * w) * 4 + 3] = 0;
        rgba[(y * w + w - 1) * 4 + 3] = 0;
    }
    for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
            const tl = lum[(y - 1) * w + (x - 1)];
            const t = lum[(y - 1) * w + x];
            const tr = lum[(y - 1) * w + (x + 1)];
            const ml = lum[y * w + (x - 1)];
            const mr = lum[y * w + (x + 1)];
            const bl = lum[(y + 1) * w + (x - 1)];
            const b = lum[(y + 1) * w + x];
            const br = lum[(y + 1) * w + (x + 1)];
            const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
            const gy = bl + 2 * b + br - (tl + 2 * t + tr);
            emit(x, y, Math.sqrt(gx * gx + gy * gy));
        }
    }
}
/** 滤镜分发器 */
function applyFilter(rgba, w, h, options = {}) {
    switch (options.id ?? 'none') {
        case 'mosaic':
            applyMosaic(rgba, w, h, options.block ?? 8);
            break;
        case 'cartoon':
            applyPosterize(rgba, w, h, options.levels ?? 6);
            break;
        case 'sketch':
            applySketch(rgba, w, h, options.threshold ?? 80);
            break;
        case 'grayscale':
            applyGrayscale(rgba, w, h);
            break;
        case 'sepia':
            applySepia(rgba, w, h);
            break;
        case 'none':
        default:
            break;
    }
}
