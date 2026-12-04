<script setup lang="ts">
import {
  completeCurrent,
  currentStep,
  followCurrentIndex,
  followProgress,
  followSteps,
  selectStep,
  toggleFollow,
} from '../core/follow';
</script>

<template>
  <div class="follow">
    <div class="head">
      <span class="title">跟拼模式</span>
      <button class="close" title="关闭跟拼" @click="toggleFollow">✕</button>
    </div>

    <div class="progress">
      <span class="ptext">
        第 {{ Math.min(followCurrentIndex + 1, followProgress.totalSteps) }} /
        {{ followProgress.totalSteps }} 步 · 已完成 {{ followProgress.percent }}%
      </span>
      <div class="bar">
        <div class="fill" :style="{ width: followProgress.percent + '%' }"></div>
      </div>
    </div>

    <div v-if="currentStep" class="now">
      <span class="big" :style="{ background: currentStep.hex }"></span>
      <div class="nowinfo">
        <span class="nowcode">{{ currentStep.code }}</span>
        <span class="nowcount">共 {{ currentStep.total }} 颗</span>
      </div>
    </div>

    <div class="list">
      <div
        v-for="(s, i) in followSteps"
        :key="s.index"
        class="row"
        :class="{ cur: i === followCurrentIndex, done: s.done }"
        @click="selectStep(i)"
      >
        <span class="swatch" :style="{ background: s.hex }"></span>
        <span class="code">{{ s.code }}</span>
        <span class="count">{{ s.total }}</span>
        <span v-if="s.done" class="tick">✓</span>
      </div>
    </div>

    <div class="actions">
      <button class="btn ghost" @click="selectStep(followCurrentIndex - 1)">上一步</button>
      <button class="btn primary" @click="completeCurrent">完成此色</button>
    </div>
  </div>
</template>

<style scoped>
.follow {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
}
.head {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.title {
  font-size: 15px;
  font-weight: 600;
}
.close {
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  border-radius: var(--radius-sm);
  font-size: 13px;
  line-height: 1;
}
.close:hover {
  background: #f4f4f5;
  color: var(--text);
}
.progress {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ptext {
  font-size: 12px;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.bar {
  height: 6px;
  border-radius: 3px;
  background: var(--line);
  overflow: hidden;
}
.fill {
  height: 100%;
  background: #2563eb;
  border-radius: 3px;
  transition: width 0.2s ease;
}
.now {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border: 1px solid var(--line-strong);
  border-radius: var(--radius-ctl);
  background: var(--panel);
}
.big {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(16, 24, 40, 0.14);
  flex: none;
}
.nowinfo {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.nowcode {
  font-size: 18px;
  font-weight: 600;
}
.nowcount {
  font-size: 12px;
  color: var(--muted);
}
.list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  border: 1px solid var(--line);
  border-radius: var(--radius-ctl);
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  font-size: 13px;
  cursor: pointer;
}
.row:hover {
  background: #f4f4f5;
}
.row.cur {
  background: #eef2ff;
  box-shadow: inset 2px 0 0 #2563eb;
}
.row.done .code,
.row.done .count {
  color: var(--muted);
  text-decoration: line-through;
}
.swatch {
  width: 14px;
  height: 14px;
  border: 1px solid rgba(16, 24, 40, 0.14);
  border-radius: var(--radius-sm);
  flex: none;
}
.code {
  flex: 1;
}
.count {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.tick {
  color: #2563eb;
  font-weight: 600;
}
.actions {
  display: flex;
  gap: 8px;
}
.btn {
  flex: 1;
  height: 32px;
  border-radius: var(--radius-ctl);
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
}
.btn.ghost {
  border: 1px solid var(--line-strong);
  background: var(--panel);
  color: var(--text);
}
.btn.ghost:hover {
  background: #f4f4f5;
}
.btn.primary {
  border: 1px solid #18181b;
  background: #18181b;
  color: #fff;
}
.btn.primary:hover {
  background: #2b2b30;
}
</style>
