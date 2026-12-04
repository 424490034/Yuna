/**
 * keybindingConflictCore：键位规范化、claims 构建、冲突检测与默认键让位。
 * 全部为纯函数，只影响比较，不改变任何实际命令绑定。
 */

/** 修饰键统一顺序 */
export const KEYBINDING_MODIFIER_ORDER = ['ctrl', 'alt', 'shift', 'meta'] as const;

/** 规范化修饰键名 */
export type KeybindingModifier = (typeof KEYBINDING_MODIFIER_ORDER)[number];

/** 修饰键别名 → 规范名（super/cmd/win 统一归一为 meta，兼容旧数据） */
const MODIFIER_ALIASES: Readonly<Record<string, KeybindingModifier>> = {
	ctrl: 'ctrl',
	control: 'ctrl',
	alt: 'alt',
	option: 'alt',
	shift: 'shift',
	meta: 'meta',
	cmd: 'meta',
	command: 'meta',
	win: 'meta',
	windows: 'meta',
	super: 'meta',
};

/** 键名别名 → 规范名 */
const KEY_NAME_ALIASES: Readonly<Record<string, string>> = {
	esc: 'escape',
	return: 'enter',
	spacebar: 'space',
};

/** 解析后的单个键 id */
export interface ParsedKeyId {
	/** 规范化修饰键（已按顺序） */
	modifiers: KeybindingModifier[];
	/** 规范化基础键名（无基础键时为空串） */
	key: string;
}

/** 按加号拆分键串；结尾加号视为真正的加号键 */
function splitKeyTokens(rawKey: string): string[] {
	const tokens = rawKey.split('+');
	if (tokens.length > 1 && tokens[tokens.length - 1].trim() === '') {
		tokens.pop();
		tokens.push('+');
	}
	return tokens;
}

/** 解析键位 id 为修饰键与基础键 */
export function parseKeyId(rawKey: string): ParsedKeyId {
	const text = rawKey === ' ' ? 'space' : rawKey.trim();
	if (!text) {
		return { modifiers: [], key: '' };
	}
	const modifierSet = new Set<KeybindingModifier>();
	let key = '';
	for (const token of splitKeyTokens(text)) {
		const lower = token.trim().toLowerCase();
		if (!lower) continue;
		const modifier = MODIFIER_ALIASES[lower];
		if (modifier) {
			modifierSet.add(modifier);
		} else {
			key = KEY_NAME_ALIASES[lower] ?? lower;
		}
	}
	return {
		modifiers: KEYBINDING_MODIFIER_ORDER.filter((modifier) => modifierSet.has(modifier)),
		key,
	};
}

/** 规范化单个和弦：修饰键排序、别名归一、大小写/空白归一 */
export function canonicalKeyId(rawKey: string): string {
	const parsed = parseKeyId(rawKey);
	const parts: string[] = [...parsed.modifiers];
	if (parsed.key) {
		parts.push(parsed.key);
	}
	return parts.join('+');
}

/** 规范化空格分隔的和弦序列 */
export function canonicalKeySequence(rawSequence: string): string {
	return rawSequence
		.trim()
		.split(/\s+/)
		.filter((part) => part.length > 0)
		.map((part) => canonicalKeyId(part))
		.filter((part) => part.length > 0)
		.join(' ');
}

/** 规范化键位列表：逐项 canonical 后去重保序 */
export function canonicalKeyList(keys: string | readonly string[] | undefined): string[] {
	if (keys === undefined) {
		return [];
	}
	const source = typeof keys === 'string' ? [keys] : keys;
	const result: string[] = [];
	for (const raw of source) {
		const canonical = canonicalKeySequence(raw);
		if (canonical && !result.includes(canonical)) {
			result.push(canonical);
		}
	}
	return result;
}

/** 键位来源：默认键不参与冲突 */
export type KeybindingSource = 'default' | 'user';

/** 单个动作的键位条目 */
export interface KeybindingEntry {
	/** 动作 id */
	actionId: string;
	/** 键位（单个或列表） */
	keys: string | readonly string[];
	/** 来源；缺省视为默认键 */
	source?: KeybindingSource;
}

/** claims 构建结果 */
export interface KeybindingClaims {
	/** 规范化和弦 → 动作 id 列表 */
	byKey: ReadonlyMap<string, readonly string[]>;
	/** 动作 id → 规范化和弦列表 */
	byAction: ReadonlyMap<string, readonly string[]>;
}

/** 构建 claims：统计每个和弦被哪些动作占用 */
export function buildKeybindingClaims(entries: readonly KeybindingEntry[]): KeybindingClaims {
	const byKey = new Map<string, string[]>();
	const byAction = new Map<string, string[]>();
	for (const entry of entries) {
		const keys = canonicalKeyList(entry.keys);
		byAction.set(entry.actionId, keys);
		for (const key of keys) {
			const claimants = byKey.get(key);
			if (claimants) {
				if (!claimants.includes(entry.actionId)) {
					claimants.push(entry.actionId);
				}
			} else {
				byKey.set(key, [entry.actionId]);
			}
		}
	}
	return { byKey, byAction };
}

/** 冲突项：一个和弦被多个动作占用 */
export interface KeybindingConflict {
	/** 规范化和弦 */
	key: string;
	/** 冲突动作 id（去重保序） */
	actionIds: string[];
}

/** 冲突检测选项 */
export interface DetectKeybindingConflictOptions {
	/** 是否把默认键也计入冲突（默认 false） */
	includeDefaults?: boolean;
}

/** 检测同键多动作冲突；默认只统计用户绑定，默认键不算冲突 */
export function detectKeybindingConflicts(
	entries: readonly KeybindingEntry[],
	options: DetectKeybindingConflictOptions = {}
): KeybindingConflict[] {
	const includeDefaults = options.includeDefaults === true;
	const scoped = includeDefaults
		? entries
		: entries.filter((entry) => (entry.source ?? 'default') === 'user');
	const claims = buildKeybindingClaims(scoped);
	const conflicts: KeybindingConflict[] = [];
	for (const [key, actionIds] of claims.byKey) {
		if (actionIds.length > 1) {
			conflicts.push({ key, actionIds: [...actionIds] });
		}
	}
	return conflicts;
}

/** 默认键让位规则：动作的某个默认键在被用户重绑占用时丢弃 */
export interface YieldingDefaultBinding {
	/** 处于默认状态的动作 id */
	actionId: string;
	/** 可让位的默认键 */
	key: string;
}

/** 默认键让位输入 */
export interface ApplyYieldingDefaultsInput {
	/** 参与解析的键位条目 */
	entries: readonly KeybindingEntry[];
	/** 让位规则列表 */
	yieldingDefaults: readonly YieldingDefaultBinding[];
}

/** 应用默认键让位：仅当用户绑定占用了该键时移除默认动作上的同名键 */
export function applyYieldingDefaults(input: ApplyYieldingDefaultsInput): KeybindingEntry[] {
	const userKeys = new Set<string>();
	for (const entry of input.entries) {
		if ((entry.source ?? 'default') !== 'user') continue;
		for (const key of canonicalKeyList(entry.keys)) {
			userKeys.add(key);
		}
	}
	const yieldMap = new Map<string, Set<string>>();
	for (const rule of input.yieldingDefaults) {
		const key = canonicalKeySequence(rule.key);
		if (!key) continue;
		const keys = yieldMap.get(rule.actionId) ?? new Set<string>();
		keys.add(key);
		yieldMap.set(rule.actionId, keys);
	}
	return input.entries.map((entry) => {
		if ((entry.source ?? 'default') === 'user') {
			return entry;
		}
		const targets = yieldMap.get(entry.actionId);
		if (!targets || targets.size === 0) {
			return entry;
		}
		const keys = canonicalKeyList(entry.keys).filter((key) => !(targets.has(key) && userKeys.has(key)));
		return { ...entry, keys };
	});
}
