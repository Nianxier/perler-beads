/** 跟拼模式会话（电脑端）：按颜色分组出步骤、完成推进、进度统计。
 *  逻辑等价于小程序端 utils/followSteps.js，但用 Vue 响应式 + 当前活动文档。 */
import { computed, ref, watch } from 'vue';
import { colorSteps } from '@perler/core';
import { docEpoch, editor, version } from './session';

export interface FollowStep {
  /** 色卡下标 */
  index: number;
  code: string;
  hex: string;
  /** 该色总颗数 */
  total: number;
  done: boolean;
}

/** 跟拼模式是否开启（开启时画布高亮当前色、右栏显示步骤） */
export const followActive = ref(false);

const steps = ref<FollowStep[]>([]);
const current = ref(0);

function rebuild(): void {
  steps.value = colorSteps(editor.pattern).map((s) => ({
    index: s.index,
    code: s.code,
    hex: s.hex,
    total: s.cells.length,
    done: false,
  }));
  current.value = steps.value.length > 0 ? 0 : -1;
}

// 当前文档身份变化（新建/切换/载入/换色卡）时重建并退出跟拼
watch(docEpoch, () => {
  rebuild();
  followActive.value = false;
});

// 初始化
rebuild();

/** 当前步骤（current=-1 表示全部完成） */
export const currentStep = computed<FollowStep | null>(() => {
  void version.value;
  return current.value >= 0 ? (steps.value[current.value] ?? null) : null;
});

/** 当前高亮的色卡下标（画布据此把其余色变灰） */
export const followHighlightIndex = computed<number | null>(() =>
  followActive.value ? (currentStep.value?.index ?? null) : null,
);

/** 进度：已完成步数/总步数、已完成颗数/总颗数 */
export const followProgress = computed(() => {
  const doneSteps = steps.value.filter((s) => s.done).length;
  const doneCells = steps.value.reduce((n, s) => n + (s.done ? s.total : 0), 0);
  const allCells = steps.value.reduce((n, s) => n + s.total, 0);
  return {
    doneSteps,
    totalSteps: steps.value.length,
    doneCells,
    allCells,
    percent: allCells > 0 ? Math.round((doneCells / allCells) * 100) : 0,
  };
});

/** 全部步骤（只读列表，供面板渲染） */
export const followSteps = computed<FollowStep[]>(() => steps.value);

/** 当前步骤下标（-1=全部完成） */
export const followCurrentIndex = computed<number>(() => current.value);

export function selectStep(i: number): void {
  if (i >= 0 && i < steps.value.length) current.value = i;
}

export function completeCurrent(): void {
  const i = current.value;
  if (i < 0 || i >= steps.value.length) return;
  steps.value[i].done = true;
  const next = steps.value.findIndex((s) => !s.done);
  current.value = next;
}

export function toggleFollow(): void {
  followActive.value = !followActive.value;
}
