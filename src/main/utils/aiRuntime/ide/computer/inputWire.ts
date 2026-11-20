// info 输入动作到 worker 协议转换：坐标路径人类化、快捷键展开与 wire 形状归一
// info 文本原文只进入 wire 载荷，不进入结果摘要

import { resolveKeySequence, type DesktopInputAction } from './inputActions';
import { planPointerPath, type PointerPoint } from './humanized';

/** worker 动作（鼠标坐标已展开为路径点） */
export type WireInputAction =
  | { kind: 'move'; points: PointerPoint[] }
  | {
      kind: 'click';
      points: PointerPoint[];
      button: 'left' | 'right' | 'middle';
      clicks: 1 | 2;
    }
  | {
      kind: 'drag';
      points: PointerPoint[];
      button: 'left' | 'right' | 'middle';
    }
  | { kind: 'type'; text: string }
  | { kind: 'keys'; steps: Array<{ virtualKey: number; up: boolean }> }
  | { kind: 'scroll'; deltaY: number; deltaX: number }
  | { kind: 'pointer' }
  | { kind: 'resume' }
  | { kind: 'ping' }
  | { kind: 'close' };

/** 转换选项 */
export interface WireActionOptions {
  /** 已知的当前指针位置（未知时按目标点起步） */
  from?: PointerPoint;
  /** 随机源（测试注入） */
  random?: () => number;
}

/** 构造路径（同一目标点时退化为单点） */
function pathTo(
  from: PointerPoint | undefined,
  target: PointerPoint,
  humanize: boolean,
  random: (() => number) | undefined,
): PointerPoint[] {
  if (!humanize || !from) {
    return [target];
  }
  return planPointerPath(from, target, random ? { random } : {});
}

/** 转换单个输入动作 */
export function toWireAction(
  action: DesktopInputAction,
  options: WireActionOptions = {},
): WireInputAction {
  const random = options.random;
  const humanize = 'humanize' in action ? action.humanize === true : false;
  if (action.kind === 'move') {
    return {
      kind: 'move',
      points: pathTo(options.from, { x: action.x, y: action.y }, humanize, random),
    };
  }
  if (action.kind === 'click') {
    return {
      kind: 'click',
      points: pathTo(options.from, { x: action.x, y: action.y }, humanize, random),
      button: action.button ?? 'left',
      clicks: action.clicks ?? 1,
    };
  }
  if (action.kind === 'drag') {
    const start = { x: action.fromX, y: action.fromY };
    const target = { x: action.toX, y: action.toY };
    return {
      kind: 'drag',
      points: pathTo(start, target, humanize, random),
      button: action.button ?? 'left',
    };
  }
  if (action.kind === 'type') {
    return { kind: 'type', text: action.text };
  }
  if (action.kind === 'press') {
    const keys = [...(action.modifiers ?? []), action.key];
    const sequence = resolveKeySequence(keys);
    if (!sequence.ok) {
      throw new Error(sequence.reason);
    }
    return {
      kind: 'keys',
      steps: sequence.value.map((step) => ({
        virtualKey: step.virtualKey,
        up: step.kind === 'up',
      })),
    };
  }
  if (action.kind === 'shortcut') {
    const sequence = resolveKeySequence(action.keys);
    if (!sequence.ok) {
      throw new Error(sequence.reason);
    }
    return {
      kind: 'keys',
      steps: sequence.value.map((step) => ({
        virtualKey: step.virtualKey,
        up: step.kind === 'up',
      })),
    };
  }
  return {
    kind: 'scroll',
    deltaY: action.deltaY,
    deltaX: action.deltaX ?? 0,
  };
}
