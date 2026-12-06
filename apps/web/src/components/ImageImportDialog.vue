<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { DEFAULT_PALETTE_ID, getPalette, type Pattern } from '@perler/core';
import {
  bgTolerance,
  closeImageImport,
  filterBlock,
  filterId,
  filterLevels,
  filterThreshold,
  importDither,
  importFit,
  importMaxColors,
  importSize,
  importWidth,
  pendingImageFile,
  removeBg,
} from '../core/imageImport';
import { fileToRgba, rgbaToPatternWithAdvice, type ImportImageOptions } from '../core/fileIO';
import {
  loadDocument,
  ownedColorsCodes,
  parseOwnedIndices,
  setOwnedColorsCodes,
  showToast,
  viewApi,
} from '../core/session';
import { renderPattern } from '../core/renderPattern';

const objectUrl = ref<string | null>(null);
const preview = ref<HTMLCanvasElement | null>(null);
const result = ref<{ pattern: Pattern; missing: number[] } | null>(null);
const busy = ref(false);
const error = ref('');

// 原图像素（解码一次缓存，换选项不再重复解码）
const srcData = ref<Uint8ClampedArray | null>(null);
const srcWidth = ref(0);
const srcHeight = ref(0);

// 去背景：点击取样背景色（null = 自动四角平均）；羽化
const bgColor = ref<[number, number, number] | null>(null);
const bgFeather = ref(0);
const bgColorHex = computed(() =>
  bgColor.value ? `rgb(${bgColor.value[0]},${bgColor.value[1]},${bgColor.value[2]})` : '',
);

watch(
  pendingImageFile,
  (f) => {
    if (objectUrl.value) {
      URL.revokeObjectURL(objectUrl.value);
      objectUrl.value = null;
    }
    srcData.value = null;
    srcWidth.value = 0;
    srcHeight.value = 0;
    bgColor.value = null;
    result.value = null;
    error.value = '';
    if (f) {
      objectUrl.value = URL.createObjectURL(f);
      void decode(f);
    }
  },
  { immediate: true },
);

async function decode(file: File): Promise<void> {
  busy.value = true;
  error.value = '';
  try {
    const { data, width, height } = await fileToRgba(file);
    srcData.value = data;
    srcWidth.value = width;
    srcHeight.value = height;
    schedule();
  } catch (err) {
    result.value = null;
    error.value = (err as Error).message || '图片解析失败';
  } finally {
    busy.value = false;
  }
}

function onOwnedInput(e: Event): void {
  setOwnedColorsCodes((e.target as HTMLInputElement).value);
}

function buildOptions(): ImportImageOptions {
  return {
    sizeMode: importSize.value,
    width: importWidth.value,
    fit: importFit.value,
    dither: importDither.value,
    maxColors: importMaxColors.value || undefined,
    removeBackground: removeBg.value,
    backgroundTolerance: removeBg.value ? bgTolerance.value : undefined,
    background: removeBg.value ? (bgColor.value ?? undefined) : undefined,
    feather: removeBg.value ? bgFeather.value : undefined,
    filter: { id: filterId.value, block: filterBlock.value, levels: filterLevels.value, threshold: filterThreshold.value },
  };
}

function onImageClick(e: MouseEvent): void {
  const img = e.currentTarget as HTMLImageElement;
  const data = srcData.value;
  if (!data || srcWidth.value < 1 || srcHeight.value < 1) return;
  const rect = img.getBoundingClientRect();
  const scale = Math.min(rect.width / srcWidth.value, rect.height / srcHeight.value);
  const ox = (rect.width - srcWidth.value * scale) / 2;
  const oy = (rect.height - srcHeight.value * scale) / 2;
  let x = Math.floor((e.clientX - rect.left - ox) / scale);
  let y = Math.floor((e.clientY - rect.top - oy) / scale);
  x = Math.max(0, Math.min(srcWidth.value - 1, x));
  y = Math.max(0, Math.min(srcHeight.value - 1, y));
  const o = (y * srcWidth.value + x) * 4;
  bgColor.value = [data[o], data[o + 1], data[o + 2]];
}

function drawPreview(pattern: Pattern): void {
  const cv = preview.value;
  if (!cv) return;
  const cssW = cv.clientWidth || 320;
  const cssH = cv.clientHeight || 320;
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(cssW * dpr);
  cv.height = Math.round(cssH * dpr);
  const ctx = cv.getContext('2d');
  if (!ctx) return;
  const pal = getPalette(pattern.paletteId);
  const cell = Math.min(cssW / pattern.width, cssH / pattern.height);
  renderPattern(
    ctx,
    pattern,
    pal,
    { cell, ox: (cssW - pattern.width * cell) / 2, oy: (cssH - pattern.height * cell) / 2 },
    { showGrid: false, showCodes: false },
    cssW,
    cssH,
    dpr,
  );
}

let timer = 0;
function schedule(): void {
  if (timer) window.clearTimeout(timer);
  timer = window.setTimeout(run, 150);
}

async function run(): Promise<void> {
  const data = srcData.value;
  if (!data) return;
  busy.value = true;
  error.value = '';
  try {
    const owned = parseOwnedIndices(DEFAULT_PALETTE_ID, ownedColorsCodes.value);
    const res = rgbaToPatternWithAdvice(
      data,
      srcWidth.value,
      srcHeight.value,
      pendingImageFile.value?.name ?? '图片',
      buildOptions(),
      owned.length > 0 ? owned : undefined,
    );
    result.value = { pattern: res.pattern, missing: res.missing.map((m) => m.index) };
    drawPreview(res.pattern);
  } catch (err) {
    result.value = null;
    error.value = (err as Error).message || '图片解析失败';
  } finally {
    busy.value = false;
  }
}

watch(
  [importSize, importWidth, importFit, importDither, importMaxColors, removeBg, bgTolerance, bgFeather, bgColor, filterId, filterBlock, filterLevels, filterThreshold, ownedColorsCodes],
  schedule,
  { immediate: true },
);

function confirm(): void {
  if (!result.value) return;
  const pat = result.value.pattern;
  loadDocument(pat);
  viewApi.value?.fit();
  const owned = parseOwnedIndices(DEFAULT_PALETTE_ID, ownedColorsCodes.value);
  if (importSize.value === 'auto' && (pat.width === 200 || pat.height === 200)) {
    showToast('图片较大，已按长边 200 格自适应（可用「调整大小」再改）');
  } else if (result.value.missing.length > 0) {
    showToast(`仅用你有的 ${owned.length} 色出图；另缺 ${result.value.missing.length} 色已就近替代`);
  }
  closeImageImport();
}

function cancel(): void {
  closeImageImport();
}

onBeforeUnmount(() => {
  if (timer) window.clearTimeout(timer);
  if (objectUrl.value) URL.revokeObjectURL(objectUrl.value);
});
</script>

<template>
  <div class="overlay" @click.self="cancel">
    <div class="card wide">
      <div class="head">
        <span class="title">图片转图纸预览</span>
        <button class="close" title="关闭" @click="cancel">×</button>
      </div>

      <div class="previews">
        <div class="pane">
          <div class="pane-title">
            原图
            <span v-if="removeBg" class="hint">点击取样背景色</span>
          </div>
          <div class="pane-box">
            <img
              v-if="objectUrl"
              :src="objectUrl"
              alt="原图"
              :class="{ sampling: removeBg }"
              @click="onImageClick"
            />
          </div>
        </div>
        <div class="pane">
          <div class="pane-title">
            豆图预览
            <span v-if="result" class="dims">{{ result.pattern.width }}×{{ result.pattern.height }} 格</span>
          </div>
          <div class="pane-box"><canvas ref="preview" class="pv" /></div>
        </div>
      </div>

      <div class="opts">
        <select v-model="importSize" class="sel" title="按图片自适应：画布=图片像素尺寸；指定格数：图片缩放进画布">
          <option value="auto">按图片自适应</option>
          <option value="custom">指定格数</option>
        </select>
        <template v-if="importSize === 'custom'">
          <span class="lbl">宽</span>
          <input v-model.number="importWidth" class="num" type="number" min="1" max="500" />
          <span class="lbl">格</span>
          <select v-model="importFit" class="sel">
            <option value="contain">等比留边</option>
            <option value="stretch">拉伸铺满</option>
          </select>
        </template>
        <label class="chk" title="Floyd-Steinberg 抖动，细节更丰富"><input v-model="importDither" type="checkbox" /> 抖动</label>
        <select v-model.number="importMaxColors" class="sel" title="精细度：越粗颜色越少（合并类似色）">
          <option :value="0">精细度·不限</option>
          <option :value="64">精细·64色</option>
          <option :value="32">中·32色</option>
          <option :value="16">粗·16色</option>
        </select>
      </div>

      <div class="opts">
        <label class="chk" title="自动把与边缘背景相近的连通区域去掉（置空）">
          <input v-model="removeBg" type="checkbox" /> 去背景
        </label>
        <template v-if="removeBg">
          <span class="lbl">容差</span>
          <input v-model.number="bgTolerance" class="range" type="range" min="0" max="120" step="1" />
          <span class="lbl">{{ bgTolerance }}</span>
          <span class="lbl">羽化</span>
          <input v-model.number="bgFeather" class="range" type="range" min="0" max="80" step="1" />
          <span class="lbl">{{ bgFeather }}</span>
          <button
            type="button"
            class="sample-btn"
            :class="{ on: !!bgColor }"
            title="在左侧原图上点击取样背景色；点这里回到自动（四角平均色）"
            @click="bgColor = null"
          >
            <span class="swatch" :style="{ background: bgColorHex || 'transparent' }" />
            {{ bgColor ? '已取样' : '自动背景' }}
          </button>
        </template>
      </div>

      <div class="opts">
        <span class="lbl" title="量化前先做像素级风格化预处理">风格化</span>
        <select v-model="filterId" class="sel">
          <option value="none">原图</option>
          <option value="mosaic">马赛克</option>
          <option value="cartoon">卡通</option>
          <option value="sketch">铅笔画</option>
          <option value="grayscale">灰度</option>
          <option value="sepia">复古</option>
        </select>
        <template v-if="filterId === 'mosaic'">
          <span class="lbl">块</span>
          <input v-model.number="filterBlock" class="range" type="range" min="2" max="32" step="1" />
          <span class="lbl">{{ filterBlock }}</span>
        </template>
        <template v-else-if="filterId === 'cartoon'">
          <span class="lbl">色阶</span>
          <input v-model.number="filterLevels" class="range" type="range" min="2" max="16" step="1" />
          <span class="lbl">{{ filterLevels }}</span>
        </template>
        <template v-else-if="filterId === 'sketch'">
          <span class="lbl">阈值</span>
          <input v-model.number="filterThreshold" class="range" type="range" min="10" max="300" step="5" />
          <span class="lbl">{{ filterThreshold }}</span>
        </template>
      </div>

      <div class="opts">
        <span class="lbl" title="留空=全色卡；填入你手头有的色号（逗号分隔），出图只用这些色并提示缺哪些">我有的色号</span>
        <input
          class="owned-input"
          type="text"
          placeholder="留空=全色卡；如 A01,B02,C03"
          :value="ownedColorsCodes"
          @input="onOwnedInput"
        />
      </div>

      <p v-if="error" class="err">{{ error }}</p>
      <p v-else-if="result && result.missing.length" class="missing">
        只用你有的色号出图，另缺 {{ result.missing.length }} 色已就近替代（可勾选去背景或调容差再看效果）
      </p>

      <div class="actions">
        <button class="btn" @click="cancel">取消</button>
        <button class="btn primary" :disabled="!result || busy" @click="confirm">确定导入</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.card.wide {
  width: 720px;
}
.previews {
  display: flex;
  gap: 12px;
  margin-top: 6px;
}
.pane {
  flex: 1;
  min-width: 0;
}
.pane-title {
  font-size: 12px;
  color: var(--muted);
  margin-bottom: 6px;
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.pane-title .dims {
  color: var(--muted);
  font-size: 11px;
}
.pane-title .hint {
  color: var(--accent);
  font-size: 11px;
}
.pane-box {
  height: 280px;
  border: 1px solid var(--line);
  border-radius: var(--radius-ctl);
  background: #f4f4f5;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.pane-box img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.pane-box img.sampling {
  cursor: crosshair;
}
.pane-box .pv {
  width: 100%;
  height: 100%;
}
.opts {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  flex-wrap: wrap;
}
.owned-input {
  flex: 1;
  min-width: 220px;
  height: 32px;
  padding: 0 8px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-ctl);
  background: var(--panel);
  color: var(--text);
  font-size: 13px;
}
.range {
  width: 120px;
}
.sample-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-ctl);
  background: var(--panel);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.sample-btn.on {
  border-color: var(--accent);
  color: var(--accent);
}
.swatch {
  width: 14px;
  height: 14px;
  border-radius: 3px;
  border: 1px solid var(--line);
}
.missing {
  margin: 10px 0 0;
  font-size: 12px;
  color: #b45309;
}
.err {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--danger);
}
</style>
