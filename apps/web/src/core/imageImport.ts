/** 图片导入共享状态：开始向导与工具栏共用。
 *  选图后打开「并排对比预览」弹窗，统一在此调整参数并确认。 */
import { ref } from 'vue';
import type { FilterId } from '@perler/core';

export const showImageImport = ref(false);
export const pendingImageFile = ref<File | null>(null);

// 导入选项（模块级 ref：应用会话内保留上次设置）
export const importSize = ref<'auto' | 'custom'>('auto');
export const importWidth = ref(64);
export const importFit = ref<'contain' | 'stretch'>('contain');
export const importDither = ref(false);
export const importMaxColors = ref(64);
export const removeBg = ref(false);
export const bgTolerance = ref(48);
// 风格化滤镜
export const filterId = ref<FilterId>('none');
export const filterBlock = ref(8);
export const filterLevels = ref(6);
export const filterThreshold = ref(80);

export function openImageImport(file: File): void {
  pendingImageFile.value = file;
  showImageImport.value = true;
}

export function closeImageImport(): void {
  showImageImport.value = false;
  pendingImageFile.value = null;
}
