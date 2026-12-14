/**
 * dshShortcutBinding — 快捷键物理键绑定与平台展示纯函数。
 *
 * 负责物理键 code 校验、primary 修饰键展开、绑定冲突判定与键帽文案生成。
 */
import type {
  DshNormalizedBinding,
  DshShortcutBinding,
  DshShortcutModifier,
  DshShortcutPlatform,
} from './dshShortcutContracts';

/** 特殊物理键展示名 */
const KEY_NAMES: Readonly<Record<string, string>> = {
  Slash: '/',
  Comma: ',',
  Period: '.',
  Backslash: '\\',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Enter: 'Enter',
  Escape: 'Esc',
  Space: 'Space',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

/** 规范修饰键顺序 */
const MODIFIER_ORDER = ['control', 'alt', 'shift', 'meta'] as const;

/** 字母 / 数字 / 功能键物理 code 校验 */
const CODE_PATTERN = /^(Key[A-Z]|Digit[0-9]|F([1-9]|1[0-9]|2[0-4]))$/u;

/** macOS 修饰键符号 */
const MAC_MODIFIER_SYMBOLS: Readonly<Record<string, string>> = {
  control: '⌃',
  alt: '⌥',
  shift: '⇧',
  meta: '⌘',
};

/** 非 macOS 修饰键符号 */
const DEFAULT_MODIFIER_SYMBOLS: Readonly<Record<string, string>> = {
  control: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
};

/** 无障碍修饰键名称 */
const ARIA_MODIFIER_NAMES: Readonly<Record<string, string>> = {
  control: 'Control',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
};

/**
 * 规范化快捷键绑定（展开 primary、去重修饰键、校验物理键 code）
 *
 * @param binding 声明态绑定
 * @param platform 设备平台
 * @returns 规范化绑定
 */
export function normalizeDshShortcutBinding(
  binding: DshShortcutBinding,
  platform: DshShortcutPlatform,
): DshNormalizedBinding {
  /** 参与排序校验的物理键 code 列表 */
  const codes = [binding.code, ...(binding.secondCode === undefined ? [] : [binding.secondCode])].sort();
  for (const code of codes) {
    if (!CODE_PATTERN.test(code) && !Object.hasOwn(KEY_NAMES, code)) {
      throw new Error(`Unsupported shortcut code: ${code}`);
    }
  }
  if (codes.length === 2 && codes[0] === codes[1]) {
    throw new Error('Shortcut keys must be distinct');
  }
  /** primary 按平台展开后的修饰键集合 */
  const modifiers = new Set<string>(
    binding.modifiers.map((value: DshShortcutModifier) =>
      value === 'primary' ? (platform === 'macos' ? 'meta' : 'control') : value,
    ),
  );
  /** 首个物理键 code */
  const firstCode = codes[0] ?? binding.code;
  /** 第二物理键 code（单键时缺省） */
  const secondCode = codes[1];
  return {
    code: firstCode,
    ...(secondCode === undefined ? {} : { secondCode }),
    modifiers: MODIFIER_ORDER.filter((value) => modifiers.has(value)),
  };
}

/**
 * 生成规范化绑定的精确匹配索引
 *
 * @param binding 规范化绑定
 * @returns 稳定索引串
 */
export function dshShortcutBindingKey(binding: DshNormalizedBinding): string {
  /** 参与索引的物理键 code 列表 */
  const codes = binding.secondCode === undefined
    ? [binding.code]
    : [binding.code, binding.secondCode].sort();
  return [...binding.modifiers, ...codes].join('+');
}

/**
 * 判定两个绑定是否重叠（同修饰键且键位相同，或单键包含于双键组合）
 *
 * @param left 规范化绑定
 * @param right 规范化绑定
 * @returns 是否重叠
 */
export function overlappingDshBindings(left: DshNormalizedBinding, right: DshNormalizedBinding): boolean {
  if (left.modifiers.join('+') !== right.modifiers.join('+')) {
    return false;
  }
  /** 左绑定键集合 */
  const leftCodes = left.secondCode === undefined ? [left.code] : [left.code, left.secondCode].sort();
  /** 右绑定键集合 */
  const rightCodes = right.secondCode === undefined ? [right.code] : [right.code, right.secondCode].sort();
  if (leftCodes.join('+') === rightCodes.join('+')) {
    return true;
  }
  return leftCodes.every((code) => rightCodes.includes(code)) || rightCodes.every((code) => leftCodes.includes(code));
}

/**
 * 生成键帽片段与无障碍快捷键文本
 *
 * @param binding 规范化绑定（null 表示未绑定）
 * @param platform 设备平台
 * @returns 键帽片段列表与 aria 文本
 */
export function presentDshShortcutBinding(
  binding: DshNormalizedBinding | null,
  platform: DshShortcutPlatform,
): { keys: readonly string[]; aria: string | undefined } {
  if (binding === null) {
    return { keys: [], aria: undefined };
  }
  /** 键帽主体文本 */
  const keyLabel = KEY_NAMES[binding.code] ?? binding.code.replace(/^(Key|Digit)/u, '');
  /** 修饰键符号表 */
  const modifierSymbols = platform === 'macos' ? MAC_MODIFIER_SYMBOLS : DEFAULT_MODIFIER_SYMBOLS;
  /** 修饰键键帽序列 */
  const modifierLabels = binding.modifiers.map((modifier) => modifierSymbols[modifier] ?? modifier);
  /** 组合后的键帽序列 */
  const keys = platform === 'windows'
    ? [...modifierLabels, keyLabel].flatMap((label, index) => (index === 0 ? [label] : ['+', label]))
    : [...modifierLabels, keyLabel];
  /** 双键组合不支持单一 aria 快捷键文本 */
  if (binding.secondCode !== undefined) {
    return { keys: [...keys, KEY_NAMES[binding.secondCode] ?? binding.secondCode.replace(/^(Key|Digit)/u, '')], aria: undefined };
  }
  /** aria 快捷键文本 */
  const aria = [...binding.modifiers.map((modifier) => ARIA_MODIFIER_NAMES[modifier] ?? modifier), keyLabel].join('+');
  return { keys, aria };
}

/**
 * 探测当前设备平台
 *
 * @returns 平台分类
 */
export function detectDshShortcutPlatform(): DshShortcutPlatform {
  if (typeof navigator === 'undefined') {
    return 'linux';
  }
  /** 平台探测原始文本 */
  const raw = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`;
  if (/mac/i.test(raw)) {
    return 'macos';
  }
  if (/win/i.test(raw)) {
    return 'windows';
  }
  return 'linux';
}
