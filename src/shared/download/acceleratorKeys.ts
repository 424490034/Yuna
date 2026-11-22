import {
  MODIFIER_ALIASES,
  isModifierKey,
  normalizeKey,
} from './acceleratorAliases';

export { isModifierKey } from './acceleratorAliases';

/** 快捷键平台 */
export type AcceleratorPlatform = 'darwin' | 'win32' | 'linux';

/** 可匹配的键盘事件字段 */
export interface KeyboardLikeEvent {
  /** 按键 */
  key: string;
  /** Ctrl 是否按下 */
  ctrlKey: boolean;
  /** Meta 是否按下 */
  metaKey: boolean;
  /** Alt 是否按下 */
  altKey: boolean;
  /** Shift 是否按下 */
  shiftKey: boolean;
}

/** 解析后的快捷键 */
export interface ParsedAccelerator {
  /** 主修饰键 */
  commandOrControl: boolean;
  /** Alt */
  alt: boolean;
  /** Shift */
  shift: boolean;
  /** 主键 */
  key: string;
}

/**
 * 归一化快捷键字符串
 * @param raw 原始快捷键
 * @returns 归一化快捷键或空
 */
export const normalizeAccelerator = (
  raw: string | null | undefined,
): string | null => {
  if (!raw) {
    return null;
  }
  let commandOrControl = false;
  let alt = false;
  let shift = false;
  let key: string | null = null;
  raw.split('+').forEach((token) => {
    const trimmed = token.trim();
    if (!trimmed) {
      return;
    }
    const modifier = MODIFIER_ALIASES.get(trimmed.toLowerCase());
    if (modifier === 'commandOrControl') {
      commandOrControl = true;
      return;
    }
    if (modifier === 'alt') {
      alt = true;
      return;
    }
    if (modifier === 'shift') {
      shift = true;
      return;
    }
    if (!key) {
      key = normalizeKey(trimmed);
    }
  });
  if (!key) {
    return null;
  }
  const parts: string[] = [];
  if (commandOrControl) {
    parts.push('CmdOrCtrl');
  }
  if (alt) {
    parts.push('Alt');
  }
  if (shift) {
    parts.push('Shift');
  }
  parts.push(key);
  return parts.join('+');
};

/**
 * 解析快捷键
 * @param raw 快捷键
 * @returns 解析结果
 */
export const parseAccelerator = (
  raw: string | null | undefined,
): ParsedAccelerator | null => {
  const normalized = normalizeAccelerator(raw);
  if (!normalized) {
    return null;
  }
  const parts = normalized.split('+');
  const key = parts[parts.length - 1];
  return {
    commandOrControl: parts.includes('CmdOrCtrl'),
    alt: parts.includes('Alt'),
    shift: parts.includes('Shift'),
    key,
  };
};

/**
 * 将键盘事件转换为快捷键
 * @param event 键盘事件
 * @returns 快捷键或空
 */
export const eventToAccelerator = (
  event: KeyboardLikeEvent,
): string | null => {
  if (isModifierKey(event.key)) {
    return null;
  }
  const key = normalizeKey(event.key);
  if (!key) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) {
    parts.push('CmdOrCtrl');
  }
  if (event.altKey) {
    parts.push('Alt');
  }
  if (event.shiftKey) {
    parts.push('Shift');
  }
  parts.push(key);
  return parts.join('+');
};

/**
 * 判断键盘事件是否命中快捷键
 * @param event 键盘事件
 * @param accelerator 快捷键
 * @returns 是否命中
 */
export const matchesAccelerator = (
  event: KeyboardLikeEvent,
  accelerator: string | null | undefined,
): boolean => {
  const parsed = parseAccelerator(accelerator);
  if (!parsed) {
    return false;
  }
  if (isModifierKey(event.key)) {
    return false;
  }
  const key = normalizeKey(event.key);
  if (!key || key !== parsed.key) {
    return false;
  }
  return (
    (event.ctrlKey || event.metaKey) === parsed.commandOrControl &&
    event.altKey === parsed.alt &&
    event.shiftKey === parsed.shift
  );
};

/**
 * 格式化快捷键用于展示
 * @param accelerator 快捷键
 * @param platform 平台
 * @returns 展示文本
 */
export const formatAccelerator = (
  accelerator: string | null | undefined,
  platform: AcceleratorPlatform = 'win32',
): string => {
  const parsed = parseAccelerator(accelerator);
  if (!parsed) {
    return '';
  }
  const parts: string[] = [];
  if (parsed.commandOrControl) {
    parts.push(platform === 'darwin' ? 'Cmd' : 'Ctrl');
  }
  if (parsed.alt) {
    parts.push(platform === 'darwin' ? 'Option' : 'Alt');
  }
  if (parsed.shift) {
    parts.push('Shift');
  }
  parts.push(parsed.key);
  return parts.join('+');
};
