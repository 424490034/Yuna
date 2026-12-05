/**
 * keyHint：键位提示的平台键帽格式化（macOS 符号 / Windows-Linux 文字）。
 * 复用 canonical 归一，只影响展示，不改变任何实际命令绑定。
 */

import {
	canonicalKeyList,
	canonicalKeySequence,
	parseKeyId,
	type KeybindingModifier,
} from './keybindingConflictCore';

/** 键帽平台 */
export type KeyHintPlatform = 'darwin' | 'win32' | 'linux' | 'unknown';

/** macOS 修饰键符号 */
const MAC_MODIFIER_LABELS: Readonly<Record<KeybindingModifier, string>> = {
	ctrl: '⌃',
	alt: '⌥',
	shift: '⇧',
	meta: '⌘',
};

/** Windows/Linux 修饰键文字 */
const PC_MODIFIER_LABELS: Readonly<Record<KeybindingModifier, string>> = {
	ctrl: 'Ctrl',
	alt: 'Alt',
	shift: 'Shift',
	meta: 'Win',
};

/** 特殊键显示名 */
const SPECIAL_KEY_LABELS: Readonly<Record<string, string>> = {
	escape: 'Esc',
	enter: 'Enter',
	space: 'Space',
	tab: 'Tab',
	backspace: 'Backspace',
	delete: 'Del',
	insert: 'Ins',
	home: 'Home',
	end: 'End',
	clear: 'Clear',
	pageup: 'PgUp',
	pagedown: 'PgDn',
	arrowleft: 'Left',
	arrowright: 'Right',
	arrowup: 'Up',
	arrowdown: 'Down',
	left: 'Left',
	right: 'Right',
	up: 'Up',
	down: 'Down',
};

/** 基础键显示名：字母/功能键转大写，符号保持原样 */
function formatBaseKey(key: string): string {
	const special = SPECIAL_KEY_LABELS[key];
	if (special) {
		return special;
	}
	if (/^[a-z]$/.test(key) || /^f(?:[1-9]|1[0-2])$/.test(key)) {
		return key.toUpperCase();
	}
	if (key.length === 1) {
		return key;
	}
	return key.charAt(0).toUpperCase() + key.slice(1);
}

/** 单个和弦的平台键帽（macOS 符号直连，其他平台用 + 连接） */
export function formatKeyHint(rawKey: string, platform: KeyHintPlatform): string {
	const parsed = parseKeyId(rawKey);
	const labels = platform === 'darwin' ? MAC_MODIFIER_LABELS : PC_MODIFIER_LABELS;
	const modifierLabels = parsed.modifiers.map((modifier) => labels[modifier]);
	if (!parsed.key) {
		return platform === 'darwin' ? modifierLabels.join('') : modifierLabels.join('+');
	}
	const base = formatBaseKey(parsed.key);
	return platform === 'darwin'
		? `${modifierLabels.join('')}${base}`
		: [...modifierLabels, base].join('+');
}

/** 和弦序列的平台键帽（段间用空格） */
export function formatKeySequenceHint(rawSequence: string, platform: KeyHintPlatform): string {
	return canonicalKeySequence(rawSequence)
		.split(' ')
		.filter((part) => part.length > 0)
		.map((part) => formatKeyHint(part, platform))
		.join(' ');
}

/** 备选键位的平台键帽（备选间用斜杠） */
export function formatKeyListHint(
	keys: string | readonly string[],
	platform: KeyHintPlatform
): string {
	return canonicalKeyList(keys)
		.map((key) => formatKeySequenceHint(key, platform))
		.filter((label) => label.length > 0)
		.join('/');
}
