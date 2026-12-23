/**
 * asyncJobWidgetViews — 后台任务小组件视图解析（纯函数）。
 * 支持 text/stat/meter；字段缺失或类别未知时显式降级为文本，不伪造数值。
 */

import type { AsyncJobWidgetInput } from '../types/asyncJobTypes';

/** 解析后的小组件视图 */
export interface AsyncJobWidgetView {
  /** 稳定键 */
  key: string;
  /** 渲染类别（terminal 走只读终端，fallback 表示降级文本） */
  kind: 'terminal' | 'text' | 'stat' | 'meter' | 'fallback';
  /** 展示标签 */
  label: string;
  /** 文本内容 */
  text: string;
  /** 数值 */
  value?: number;
  /** 数值上限 */
  max?: number;
  /** 数值单位 */
  unit?: string;
}

/** 判断有限数值 */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** 生成降级文本视图 */
function buildFallback(
  input: AsyncJobWidgetInput,
  key: string,
  label: string,
  reason: string,
): AsyncJobWidgetView {
  const text = input.fallbackText ?? input.text ?? reason;
  return { key, kind: 'fallback', label, text };
}

/**
 * 解析一组小组件输入。
 * @param inputs 主进程快照中的 widgetInputs
 */
export function resolveAsyncJobWidgetViews(
  inputs: readonly AsyncJobWidgetInput[],
): AsyncJobWidgetView[] {
  return inputs.map((input, index) => {
    const key = `${input.kind}:${input.label ?? index}:${index}`;
    const label = input.label ?? '';
    if (input.kind === 'terminal') {
      const text = input.text ?? input.fallbackText;
      if (text) {
        return { key, kind: 'terminal', label, text };
      }
      return buildFallback(input, key, label, '暂无终端输出。');
    }
    if (input.kind === 'text') {
      const text = input.text ?? input.fallbackText;
      if (text) {
        return { key, kind: 'text', label, text };
      }
      return buildFallback(input, key, label, '暂无文本内容。');
    }
    if (input.kind === 'stat') {
      if (isFiniteNumber(input.value)) {
        return {
          key,
          kind: 'stat',
          label,
          text: '',
          value: input.value,
          ...(input.unit ? { unit: input.unit } : {}),
        };
      }
      return buildFallback(input, key, label, '缺少统计数值。');
    }
    if (input.kind === 'meter') {
      if (isFiniteNumber(input.value) && isFiniteNumber(input.max) && input.max > 0) {
        return {
          key,
          kind: 'meter',
          label,
          text: '',
          value: input.value,
          max: input.max,
          ...(input.unit ? { unit: input.unit } : {}),
        };
      }
      return buildFallback(input, key, label, '缺少进度数值。');
    }
    return buildFallback(input, key, label, `暂不支持的组件：${input.kind}`);
  });
}
