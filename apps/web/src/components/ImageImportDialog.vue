<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { DEFAULT_PALETTE_ID, getPalette, type Pattern } from '@perler/core';
import {
  bgTolerance,
  closeImageImport,
  importDither,
  importFit,
  importMaxColors,
  importSize,
  importWidth,
  pendingImageFile,
  removeBg,
} from '../core/imageImport';
import { imageFileToPatternWithAdvice, type ImportImageOptions } from '../core/fileIO';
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

watch(
  pendingImageFile,
  (f) => {
    if (objectUrl.value) {
      URL.revokeObjectURL(objectUrl.value);
      objectUrl.value = null;
    }
    result.value = null;
    error.value = '';
    if (f) objectUrl.value = URL.createObjectURL(f);
  },
  { immediate: true },
);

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
  };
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
  const file = pendingImageFile.value;
  if (!file) return;
  busy.value = true;
  error.value = '';
  try {
    const owned = parseOwnedIndices(DEFAULT_PALETTE_ID, ownedColorsCodes.value);
    const res = await imageFileToPatternWithAdvice(
      file,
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
  [importSize, importWidth, importFit, importDither, importMaxColors, removeBg, bgTolerance, ownedColorsCodes, pendingImageFile],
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
          <div class="pane-title">原图</div>
          <div class="pane-box"><img v-if="objectUrl" :src="objectUrl" alt="原图" /></div>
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
  width: 140px;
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
