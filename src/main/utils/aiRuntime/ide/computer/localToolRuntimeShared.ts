// info 本地电脑工具分派共用工具：参数读取、结果拼装、输入动作构造与坐标偏移
// info 所有输入动作统一走本地控制器，文本只回字符数，不记录原文

import { DesktopError } from './errors';
import { normalizeInputAction, type DesktopInputAction } from './inputActions';
import type { ElementHandle } from './localToolRuntimeTypes';
import type { DesktopAxNode, DesktopRect, DesktopWindow } from './types';

/** 读取对象参数 */
export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

/** 读取数字参数 */
export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 读取字符串参数 */
export function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** 读取字符串数组 */
export function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const items = value.filter((item): item is string => typeof item === 'string');
  return items.length > 0 ? items : null;
}

/** 读取矩形参数 */
export function asRect(value: unknown): DesktopRect | null {
  const record = asRecord(value);
  const x = asNumber(record.x);
  const y = asNumber(record.y);
  const width = asNumber(record.width);
  const height = asNumber(record.height);
  if (x === null || y === null || width === null || height === null || width <= 0 || height <= 0) {
    return null;
  }
  return { x, y, width, height };
}

/** 读取点参数（支持 [x,y] 或 {x,y}） */
export function asPoint(value: unknown): { x: number; y: number } | null {
  if (Array.isArray(value) && value.length >= 2) {
    const x = asNumber(value[0]);
    const y = asNumber(value[1]);
    return x === null || y === null ? null : { x, y };
  }
  const record = asRecord(value);
  const x = asNumber(record.x);
  const y = asNumber(record.y);
  return x === null || y === null ? null : { x, y };
}

/** 坐标偏移 */
export interface PointOffset {
  x: number;
  y: number;
}

/** 读取点参数：优先 [x,y] / {x,y}，否则按两个数字参数读取 */
function readPoint(args: unknown[], firstIndex = 0): { x: number; y: number } | null {
  const point = asPoint(args[firstIndex]);
  if (point) {
    return point;
  }
  const x = asNumber(args[firstIndex]);
  const y = asNumber(args[firstIndex + 1]);
  return x === null || y === null ? null : { x, y };
}

/** 读取并偏移点参数 */
function offsetArgsPoint(
  args: unknown[],
  firstIndex: number,
  offset: PointOffset,
): { x: number; y: number } | null {
  const point = readPoint(args, firstIndex);
  return point ? { x: point.x + offset.x, y: point.y + offset.y } : null;
}

/** 解析按键和弦为本地输入动作 */
export function buildPressAction(value: unknown, modifiers: unknown): DesktopInputAction | null {
  const keys = asStringArray(value);
  if (keys && keys.length > 0) {
    return { kind: 'shortcut', keys };
  }
  const chord = asString(value);
  if (!chord) {
    return null;
  }
  const parts = chord.split('+').map((part) => part.trim()).filter(Boolean);
  if (parts.length > 1) {
    return { kind: 'shortcut', keys: parts };
  }
  const extra = asStringArray(modifiers) ?? [];
  return { kind: 'press', key: chord, ...(extra.length ? { modifiers: extra } : {}) };
}

/** 从参数下标构造输入动作，坐标可附加偏移 */
export function buildInputAction(
  method: string,
  args: unknown[],
  offset: PointOffset = { x: 0, y: 0 },
): DesktopInputAction | null {
  const options = asRecord(args[args.length - 1]);
  const button = asString(options.button) ?? 'left';
  const count = asNumber(options.count) ?? (method === 'doubleClick' ? 2 : 1);
  if (method === 'move') {
    const point = offsetArgsPoint(args, 0, offset);
    return point ? { kind: 'move', ...point } : null;
  }
  if (method === 'click' || method === 'doubleClick') {
    const point = offsetArgsPoint(args, 0, offset);
    return point
      ? {
          kind: 'click',
          ...point,
          button: button === 'right' || button === 'middle' ? button : 'left',
          clicks: count === 2 ? 2 : 1,
        }
      : null;
  }
  if (method === 'drag') {
    const from = offsetArgsPoint(args, 0, offset);
    const to = Array.isArray(args[1])
      ? offsetArgsPoint(args, 1, offset)
      : offsetArgsPoint(args, 2, offset);
    return from && to
      ? {
          kind: 'drag',
          fromX: from.x,
          fromY: from.y,
          toX: to.x,
          toY: to.y,
          button: button === 'right' || button === 'middle' ? button : 'left',
        }
      : null;
  }
  if (method === 'scroll') {
    const first = asNumber(args[0]);
    const second = asNumber(args[1]);
    const optionRecord = asRecord(args[2]);
    const dx = asNumber(optionRecord.dx) ?? (first ?? 0);
    const dy = asNumber(optionRecord.dy) ?? (second ?? 0);
    return { kind: 'scroll', deltaX: dx, deltaY: dy };
  }
  if (method === 'type') {
    const text = typeof args[0] === 'string' ? args[0] : '';
    return text.trim() !== '' ? { kind: 'type', text } : null;
  }
  if (method === 'press') {
    return buildPressAction(args[0], options.modifiers);
  }
  return null;
}

/** 归一化输入动作，失败时抛出带提示的桌面错误 */
export function normalizeInput(action: DesktopInputAction | null, method: string): DesktopInputAction {
  if (!action) {
    throw new DesktopError(
      'INVALID_ARGUMENT',
      `方法 ${method} 缺少有效参数`,
      '按工具文档传入坐标、文本或按键参数。',
    );
  }
  const normalized = normalizeInputAction(action);
  if (!normalized.ok) {
    throw new DesktopError('INVALID_ARGUMENT', normalized.reason);
  }
  return normalized.value;
}

/** 窗口转模型记录 */
export function toWindowRecord(window: DesktopWindow): Record<string, unknown> {
  return {
    id: window.id,
    title: window.title,
    app: window.processName,
    pid: window.processId,
    x: window.bounds.x,
    y: window.bounds.y,
    width: window.bounds.width,
    height: window.bounds.height,
    focused: window.active,
    minimized: window.minimized,
    ...(window.onScreen !== undefined ? { onScreen: window.onScreen } : {}),
    covered: window.covered === true,
  };
}

/** 元素转模型记录 */
export function toElementRecord(node: DesktopAxNode | ElementHandle['node']): Record<string, unknown> {
  return {
    ref: node.ref,
    role: node.role,
    nativeRole: node.nativeRole,
    title: node.name,
    enabled: node.enabled,
    childCount: node.childCount,
    bounds: node.bounds,
  };
}
