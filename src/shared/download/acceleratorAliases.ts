/** 修饰键别名 */
export const MODIFIER_ALIASES = new Map<
  string,
  'commandOrControl' | 'alt' | 'shift'
>([
  ['cmdorctrl', 'commandOrControl'],
  ['commandorcontrol', 'commandOrControl'],
  ['cmd', 'commandOrControl'],
  ['command', 'commandOrControl'],
  ['ctrl', 'commandOrControl'],
  ['control', 'commandOrControl'],
  ['meta', 'commandOrControl'],
  ['alt', 'alt'],
  ['option', 'alt'],
  ['shift', 'shift'],
]);

/** 主键别名 */
export const KEY_ALIASES = new Map<string, string>([
  ['esc', 'Escape'],
  ['escape', 'Escape'],
  ['del', 'Delete'],
  ['delete', 'Delete'],
  ['return', 'Enter'],
  ['enter', 'Enter'],
  ['space', 'Space'],
  ['backspace', 'Backspace'],
  ['tab', 'Tab'],
  ['up', 'ArrowUp'],
  ['down', 'ArrowDown'],
  ['left', 'ArrowLeft'],
  ['right', 'ArrowRight'],
  ['arrowup', 'ArrowUp'],
  ['arrowdown', 'ArrowDown'],
  ['arrowleft', 'ArrowLeft'],
  ['arrowright', 'ArrowRight'],
  ['home', 'Home'],
  ['end', 'End'],
  ['pageup', 'PageUp'],
  ['pagedown', 'PageDown'],
  ['insert', 'Insert'],
]);

/**
 * 判断是否为纯修饰键
 * @param key 按键
 * @returns 是否纯修饰键
 */
export const isModifierKey = (key: string): boolean =>
  ['Control', 'Shift', 'Alt', 'Meta', 'OS'].includes(key);

/**
 * 归一化主键
 * @param raw 原始主键
 * @returns 归一化主键或空
 */
export const normalizeKey = (raw: string): string | null => {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const alias = KEY_ALIASES.get(trimmed.toLowerCase());
  if (alias) {
    return alias;
  }
  if (/^f\d{1,2}$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (trimmed.length === 1) {
    return trimmed.toUpperCase();
  }
  return null;
};
