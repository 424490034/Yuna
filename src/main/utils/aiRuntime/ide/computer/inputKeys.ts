// info 输入按键映射：按键名归一、虚拟键码解析与快捷键按下/松开顺序展开
// info 未知按键显式失败，禁止部分按键生效造成误操作

/** 按键序列单步 */
export interface ResolvedKeyStep {
  kind: 'down' | 'up';
  key: string;
  virtualKey: number;
}

/** 按键序列结果 */
export type ResolvedKeySequence =
  | { ok: true; value: ResolvedKeyStep[] }
  | { ok: false; reason: string };

/** 规范化按键名（小写，去掉常见别名差异） */
export function normalizeKeyName(raw: string): string {
  const key = raw.trim().toLowerCase();
  const aliases: Record<string, string> = {
    esc: 'escape',
    return: 'enter',
    cmd: 'meta',
    command: 'meta',
    control: 'ctrl',
    option: 'alt',
    ' ': 'space',
    spacebar: 'space',
    del: 'delete',
    ins: 'insert',
  };
  return aliases[key] ?? key;
}

/** 命名键映射 */
const NAMED_KEYS: Record<string, number> = {
  backspace: 0x08,
  tab: 0x09,
  enter: 0x0d,
  shift: 0x10,
  ctrl: 0x11,
  alt: 0x12,
  pause: 0x13,
  capslock: 0x14,
  escape: 0x1b,
  space: 0x20,
  pageup: 0x21,
  pagedown: 0x22,
  end: 0x23,
  home: 0x24,
  arrowleft: 0x25,
  left: 0x25,
  arrowup: 0x26,
  up: 0x26,
  arrowright: 0x27,
  right: 0x27,
  arrowdown: 0x28,
  down: 0x28,
  insert: 0x2d,
  delete: 0x2e,
  meta: 0x5b,
  win: 0x5b,
  numlock: 0x90,
  scrolllock: 0x91,
  printscreen: 0x2c,
};

/** 符号键映射 */
const SYMBOL_KEYS: Record<string, number> = {
  '-': 0xbd,
  '=': 0xbb,
  '[': 0xdb,
  ']': 0xdd,
  '\\': 0xdc,
  ';': 0xba,
  "'": 0xde,
  ',': 0xbc,
  '.': 0xbe,
  '/': 0xbf,
  '`': 0xc0,
};

/** 解析可注入按键（返回虚拟键码；未知按键返回 null） */
export function resolveVirtualKey(raw: string): number | null {
  const key = normalizeKeyName(raw);
  if (key === '') {
    return null;
  }
  if (Object.hasOwn(NAMED_KEYS, key)) {
    return NAMED_KEYS[key] ?? null;
  }
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key)) {
    return 0x6f + Number(key.slice(1));
  }
  if (/^[a-z]$/.test(key)) {
    return key.toUpperCase().charCodeAt(0);
  }
  if (/^[0-9]$/.test(key)) {
    return key.charCodeAt(0);
  }
  return SYMBOL_KEYS[key] ?? null;
}

/** 修饰键集合 */
const MODIFIER_KEYS = new Set(['ctrl', 'shift', 'alt', 'meta']);

/**
 * 展开快捷键序列：修饰键先按序按下，主键按下再松开，最后逆序松开修饰键
 * 未知按键整组拒绝，避免部分按键生效造成误操作
 */
export function resolveKeySequence(keys: string[]): ResolvedKeySequence {
  const normalized = keys.map(normalizeKeyName).filter((key) => key !== '');
  if (normalized.length === 0) {
    return { ok: false, reason: '快捷键至少需要一个按键' };
  }
  const resolved: Array<{ key: string; virtualKey: number; modifier: boolean }> = [];
  for (const key of normalized) {
    const virtualKey = resolveVirtualKey(key);
    if (virtualKey === null) {
      return { ok: false, reason: `未知按键 "${key}"` };
    }
    resolved.push({ key, virtualKey, modifier: MODIFIER_KEYS.has(key) });
  }
  const modifiers = resolved.filter((item) => item.modifier);
  const mains = resolved.filter((item) => !item.modifier);
  if (mains.length === 0) {
    return { ok: false, reason: '快捷键需要至少一个非修饰键' };
  }
  const steps: ResolvedKeyStep[] = [];
  for (const item of modifiers) {
    steps.push({ kind: 'down', key: item.key, virtualKey: item.virtualKey });
  }
  for (const item of mains) {
    steps.push({ kind: 'down', key: item.key, virtualKey: item.virtualKey });
  }
  for (const item of [...mains].reverse()) {
    steps.push({ kind: 'up', key: item.key, virtualKey: item.virtualKey });
  }
  for (const item of [...modifiers].reverse()) {
    steps.push({ kind: 'up', key: item.key, virtualKey: item.virtualKey });
  }
  return { ok: true, value: steps };
}
