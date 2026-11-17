// info 输入动作定义与归一：坐标取整、按键映射、快捷键展开与结果脱敏
// info 文本原文只用于注入，不进结果、日志或错误消息

import {
  resolveKeySequence,
  resolveVirtualKey,
  type ResolvedKeySequence,
  type ResolvedKeyStep,
} from './inputKeys';

export { resolveKeySequence, resolveVirtualKey };
export type { ResolvedKeySequence, ResolvedKeyStep };

/** 鼠标按键类型 */
export type DesktopPointerButton = 'left' | 'right' | 'middle';

/** 输入动作定义（坐标均为虚拟屏幕物理像素） */
export type DesktopInputAction =
  | { kind: 'move'; x: number; y: number; humanize?: boolean }
  | {
      kind: 'click';
      x: number;
      y: number;
      button?: DesktopPointerButton;
      clicks?: 1 | 2;
      humanize?: boolean;
    }
  | { kind: 'type'; text: string }
  | { kind: 'press'; key: string; modifiers?: string[] }
  | { kind: 'shortcut'; keys: string[] }
  | {
      kind: 'drag';
      fromX: number;
      fromY: number;
      toX: number;
      toY: number;
      button?: DesktopPointerButton;
      humanize?: boolean;
    }
  | { kind: 'scroll'; deltaY: number; deltaX?: number };

/** 输入动作种类 */
export type DesktopInputKind = DesktopInputAction['kind'];

/** 归一化成功结果 */
export type NormalizedAction =
  | { ok: true; value: DesktopInputAction }
  | { ok: false; reason: string };

/** 坐标是否合法 */
function isFinitePoint(x: unknown, y: unknown): boolean {
  return (
    typeof x === 'number' &&
    Number.isFinite(x) &&
    typeof y === 'number' &&
    Number.isFinite(y)
  );
}

/** 归一化鼠标按键 */
function normalizeButton(value: unknown): DesktopPointerButton {
  return value === 'right' || value === 'middle' ? value : 'left';
}

/** 归一化点击次数 */
function normalizeClicks(value: unknown): 1 | 2 {
  return value === 2 ? 2 : 1;
}

/** 归一化单个输入动作 */
export function normalizeInputAction(raw: unknown): NormalizedAction {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: '输入动作必须是对象' };
  }
  const action = raw as Record<string, unknown>;
  const kind = action.kind;
  if (kind === 'move') {
    if (!isFinitePoint(action.x, action.y)) {
      return { ok: false, reason: 'move 需要有限的 x/y 坐标' };
    }
    return {
      ok: true,
      value: {
        kind: 'move',
        x: Math.round(action.x as number),
        y: Math.round(action.y as number),
        ...(action.humanize === true ? { humanize: true } : {}),
      },
    };
  }
  if (kind === 'click') {
    if (!isFinitePoint(action.x, action.y)) {
      return { ok: false, reason: 'click 需要有限的 x/y 坐标' };
    }
    return {
      ok: true,
      value: {
        kind: 'click',
        x: Math.round(action.x as number),
        y: Math.round(action.y as number),
        button: normalizeButton(action.button),
        clicks: normalizeClicks(action.clicks),
        ...(action.humanize === true ? { humanize: true } : {}),
      },
    };
  }
  if (kind === 'type') {
    if (typeof action.text !== 'string' || action.text.trim() === '') {
      return { ok: false, reason: 'type 需要非空文本' };
    }
    return { ok: true, value: { kind: 'type', text: action.text } };
  }
  if (kind === 'press') {
    if (typeof action.key !== 'string' || resolveVirtualKey(action.key) === null) {
      return { ok: false, reason: `未知按键 "${String(action.key ?? '')}"` };
    }
    const modifiers = Array.isArray(action.modifiers)
      ? action.modifiers.filter((item): item is string => typeof item === 'string')
      : [];
    return { ok: true, value: { kind: 'press', key: action.key, modifiers } };
  }
  if (kind === 'shortcut') {
    const keys = Array.isArray(action.keys)
      ? action.keys.filter((item): item is string => typeof item === 'string')
      : [];
    const sequence = resolveKeySequence(keys);
    if (!sequence.ok) {
      return { ok: false, reason: sequence.reason };
    }
    return { ok: true, value: { kind: 'shortcut', keys } };
  }
  if (kind === 'drag') {
    const points = [action.fromX, action.fromY, action.toX, action.toY];
    if (!points.every((value) => typeof value === 'number' && Number.isFinite(value))) {
      return { ok: false, reason: 'drag 需要有限的起点与终点坐标' };
    }
    return {
      ok: true,
      value: {
        kind: 'drag',
        fromX: Math.round(action.fromX as number),
        fromY: Math.round(action.fromY as number),
        toX: Math.round(action.toX as number),
        toY: Math.round(action.toY as number),
        button: normalizeButton(action.button),
        ...(action.humanize === true ? { humanize: true } : {}),
      },
    };
  }
  if (kind === 'scroll') {
    if (typeof action.deltaY !== 'number' || !Number.isFinite(action.deltaY)) {
      return { ok: false, reason: 'scroll 需要有限的 deltaY' };
    }
    const deltaX =
      typeof action.deltaX === 'number' && Number.isFinite(action.deltaX)
        ? Math.round(action.deltaX)
        : 0;
    return {
      ok: true,
      value: { kind: 'scroll', deltaY: Math.round(action.deltaY), deltaX },
    };
  }
  return { ok: false, reason: `未知输入动作 "${String(kind ?? '')}"` };
}

/** worker 返回结果（文本动作不含原文） */
export interface InputWorkerResult {
  kind: DesktopInputKind;
  characters?: number;
  x?: number;
  y?: number;
}

/** 模型可见摘要（敏感文本仅保留长度） */
export interface InputOutcomeSummary {
  kind: DesktopInputKind;
  redacted: boolean;
  characters?: number;
  x?: number;
  y?: number;
}

/** 生成脱敏结果摘要 */
export function summarizeOutcome(
  action: DesktopInputAction,
  result: InputWorkerResult,
): InputOutcomeSummary {
  if (action.kind === 'type') {
    return {
      kind: 'type',
      redacted: true,
      characters: result.characters ?? Array.from(action.text).length,
    };
  }
  return {
    kind: action.kind,
    redacted: false,
    ...(result.x !== undefined ? { x: result.x } : {}),
    ...(result.y !== undefined ? { y: result.y } : {}),
  };
}
