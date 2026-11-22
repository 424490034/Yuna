// info Wayland 解析：把 wlr-randr 输出映射为桌面显示器，过滤禁用输出
// info 字段缺失时按真实值降级，不虚构显示器或尺寸

import type { DesktopDisplay } from '../types';

/** 归一化为对象记录 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null;
}

/** 读取数值字段 */
function readNumber(record: Record<string, unknown>, key: string): number | null {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 读取字符串字段 */
function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

/** 读取模式尺寸 */
function readModeSize(value: unknown): { width: number; height: number } | null {
  const mode = asRecord(value);
  if (!mode) {
    return null;
  }
  const width = readNumber(mode, 'width');
  const height = readNumber(mode, 'height');
  return width && height && width > 0 && height > 0 ? { width, height } : null;
}

/** 读取输出当前或首选模式尺寸 */
function readOutputSize(item: Record<string, unknown>): { width: number; height: number } | null {
  const current = readModeSize(item.current_mode);
  if (current) {
    return current;
  }
  const modes = item.modes;
  if (!Array.isArray(modes)) {
    return null;
  }
  const preferred = modes
    .map((mode) => asRecord(mode))
    .find((mode) => mode !== null && mode.preferred === true);
  return readModeSize(preferred) ?? readModeSize(modes[0]);
}

/** 解析 wlr-randr 显示器输出 */
export function parseWlrRandrDisplays(raw: unknown): DesktopDisplay[] {
  const root = asRecord(raw);
  const list = Array.isArray(raw)
    ? raw
    : root && Array.isArray(root.outputs)
      ? root.outputs
      : [];
  const displays: DesktopDisplay[] = [];
  for (const entry of list) {
    const item = asRecord(entry);
    if (!item || item.enabled !== true) {
      continue;
    }
    const size = readOutputSize(item);
    const id = readString(item, 'name');
    if (!size || id === '') {
      continue;
    }
    const position = asRecord(item.position);
    const x = position ? readNumber(position, 'x') ?? 0 : 0;
    const y = position ? readNumber(position, 'y') ?? 0 : 0;
    const scale = readNumber(item, 'scale') ?? 1;
    const label = readString(item, 'description') || id;
    const index = displays.length;
    displays.push({
      id,
      index,
      label,
      primary: index === 0,
      bounds: { x, y, width: size.width, height: size.height },
      workArea: { x, y, width: size.width, height: size.height },
      scaleFactor: scale > 0 ? scale : 1,
    });
  }
  return displays;
}
