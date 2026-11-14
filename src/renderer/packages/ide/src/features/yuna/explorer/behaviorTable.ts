/**
 * behaviorTable — 资源管理器行为纯函数：点击选择（多选区间）、键盘语义分发表、type-ahead 匹配器。
 * 组件层把语义动作映射到处理器；本模块不持有 DOM 状态。
 */

/** 选择状态（焦点单数 vs 选中集分离，B3.6） */
export type ExplorerSelectionState = {
	/** 键盘焦点行 key */
	focusKey: string | null;
	/** 选中集（批量操作目标） */
	selected: ReadonlySet<string>;
	/** 区间选择起点行 key（shift 点击基准） */
	anchorKey: string | null;
};

/** 点击修饰键 */
export type ClickMods = { ctrl: boolean; shift: boolean };

/**
 * 点击应用（B3.4-B3.6）：ctrl=toggle 且焦点随移、shift=anchor 区间、普通=聚焦+单选。
 * @param rows 可见行（行序即区间序）
 * @param prev 前一次选择状态
 * @param index 点击行索引
 * @param mods 修饰键
 */
export function applyRowClick(
	rows: { key: string }[],
	prev: ExplorerSelectionState,
	index: number,
	mods: ClickMods,
): ExplorerSelectionState {
	/** 目标行 key（越界防御） */
	const target = rows[index]?.key;
	if (!target) {
		return prev;
	}
	if (mods.ctrl) {
		// ctrl：toggle 选中，焦点随移，anchor 不变
		const selected = new Set(prev.selected);
		if (selected.has(target)) {
			selected.delete(target);
		} else {
			selected.add(target);
		}
		return { focusKey: target, selected, anchorKey: prev.anchorKey ?? target };
	}
	if (mods.shift) {
		// shift：anchor 到当前行区间；anchor 缺失退化为单选
		if (!prev.anchorKey) {
			return { focusKey: target, selected: new Set([target]), anchorKey: target };
		}
		const anchorIndex = rows.findIndex((r) => r.key === prev.anchorKey);
		if (anchorIndex < 0) {
			return { focusKey: target, selected: new Set([target]), anchorKey: target };
		}
		const from = Math.min(anchorIndex, index);
		const to = Math.max(anchorIndex, index);
		const selected = new Set(rows.slice(from, to + 1).map((r) => r.key));
		return { focusKey: target, selected, anchorKey: prev.anchorKey };
	}
	// 普通：单选 + 焦点 + anchor 更新
	return { focusKey: target, selected: new Set([target]), anchorKey: target };
}

/** 键盘语义动作（组件层映射到处理器） */
export type ExplorerKeyAction =
	| { type: 'focus-move'; delta: number }
	| { type: 'focus-first' }
	| { type: 'focus-last' }
	| { type: 'expand-or-descend' }
	| { type: 'collapse-or-ascend' }
	| { type: 'open' }
	| { type: 'preview-open' }
	| { type: 'toggle-select' }
	| { type: 'select-all' }
	| { type: 'page-move'; direction: -1 | 1 }
	| { type: 'begin-rename' }
	| { type: 'begin-delete' }
	| { type: 'escape' }
	| { type: 'find' }
	| { type: 'clipboard'; op: 'copy' | 'cut' | 'paste' }
	| { type: 'undo' }
	| { type: 'redo' }
	| { type: 'none' };

/** 键盘事件输入（key + 修饰键） */
export type KeyEventInput = { key: string; ctrl: boolean; shift?: boolean; alt?: boolean };

/**
 * 键盘语义分发表（B4.1-B4.9）：↑↓ 焦点移动、→ 展开/下钻、← 折叠/上移、
 * Enter 打开、Space 预览打开、F2 重命名、Delete 删除、Escape 取消、ctrl+A 全选、
 * ctrl+shift+Enter 切换多选、PageUp/PageDown 翻页、F3 与 ctrl+alt+F 查找、
 * ctrl+C/X/V 剪贴板、ctrl+Z 撤销、ctrl+shift+Z / ctrl+Y 重做；其余 none。
 * @param key 键名（KeyboardEvent.key）
 * @param mods 修饰键状态
 */
export function dispatchKey(key: string, mods: { ctrl: boolean; shift?: boolean; alt?: boolean }): ExplorerKeyAction {
	if (mods.ctrl) {
		// ctrl 组合：全选 / 切换多选 / 查找 / 剪贴板三键 / 撤销重做（大小写兼容 CapsLock 场景）
		const lower = key.toLowerCase();
		if (key === 'Enter') {
			return mods.shift ? { type: 'toggle-select' } : { type: 'none' };
		}
		if (lower === 'a') {
			return { type: 'select-all' };
		}
		if (lower === 'f' && mods.alt) {
			return { type: 'find' };
		}
		if (lower === 'c') {
			return { type: 'clipboard', op: 'copy' };
		}
		if (lower === 'x') {
			return { type: 'clipboard', op: 'cut' };
		}
		if (lower === 'v') {
			return { type: 'clipboard', op: 'paste' };
		}
		if (lower === 'z') {
			return mods.shift ? { type: 'redo' } : { type: 'undo' };
		}
		if (lower === 'y') {
			return { type: 'redo' };
		}
		return { type: 'none' };
	}
	switch (key) {
		case 'ArrowDown':
			return { type: 'focus-move', delta: 1 };
		case 'ArrowUp':
			return { type: 'focus-move', delta: -1 };
		case 'ArrowRight':
			return { type: 'expand-or-descend' };
		case 'ArrowLeft':
			return { type: 'collapse-or-ascend' };
		case 'Home':
			return { type: 'focus-first' };
		case 'End':
			return { type: 'focus-last' };
		case 'PageUp':
			return { type: 'page-move', direction: -1 };
		case 'PageDown':
			return { type: 'page-move', direction: 1 };
		case ' ':
		case 'Spacebar':
			return { type: 'preview-open' };
		case 'Enter':
			return { type: 'open' };
		case 'F2':
			return { type: 'begin-rename' };
		case 'F3':
			return { type: 'find' };
		case 'Delete':
			return { type: 'begin-delete' };
		case 'Escape':
			return { type: 'escape' };
		default:
			return { type: 'none' };
	}
}

/** 压缩链分段导航动作（←/→ 与 Home/End 在链段间移动） */
export type SegmentNavAction = 'expand-or-descend' | 'collapse-or-ascend' | 'focus-first' | 'focus-last';

/** 压缩链分段导航结果：命中段索引或退化为原有树行为 */
export type SegmentNavResult = { kind: 'segment'; index: number } | { kind: 'fallback' };

/**
 * 压缩链分段导航：链上 ←/→ 优先在路径段间移动，到达边界后退化为展开/折叠；
 * Home/End 直接定位首/末段。非压缩行（trailLength<=1）恒退化。
 * @param args 动作 + 链段数 + 当前段索引
 */
export function resolveSegmentNav(args: {
	action: SegmentNavAction;
	trailLength: number;
	activeIndex: number | null;
}): SegmentNavResult {
	/** 末段索引 */
	const last = args.trailLength - 1;
	if (args.trailLength <= 1) {
		return { kind: 'fallback' };
	}
	if (args.action === 'focus-first') {
		return { kind: 'segment', index: 0 };
	}
	if (args.action === 'focus-last') {
		return { kind: 'segment', index: last };
	}
	/** 当前段（未激活时从末段起步；越界夹到末段） */
	const current = args.activeIndex !== null && args.activeIndex >= 0 && args.activeIndex <= last ? args.activeIndex : last;
	if (args.action === 'expand-or-descend') {
		return current < last ? { kind: 'segment', index: current + 1 } : { kind: 'fallback' };
	}
	return current > 0 ? { kind: 'segment', index: current - 1 } : { kind: 'fallback' };
}

/** type-ahead 匹配器（800ms 无输入重置的防抖节奏） */
export type TypeAhead = {
	/** 输入单字符：返回命中行 index（无匹配 null，buffer 保留） */
	onChar: (ch: string) => number | null;
	/** 立即清空 buffer */
	reset: () => void;
};

/** type-ahead 无输入重置间隔（ms） */
const TYPE_AHEAD_RESET_MS = 800;

/**
 * 创建 type-ahead 匹配器：连续键入累积 buffer，命中首个 startsWith(buffer) 的标签。
 * @param getLabels 标签提供器（取当前可见行名称）
 */
export function createTypeAhead(getLabels: () => string[]): TypeAhead {
	/** 键入 buffer（小写化比较） */
	let buffer = '';
	/** 重置定时器句柄 */
	let timer: ReturnType<typeof setTimeout> | undefined;

	/** 重置 buffer（清除定时器） */
	const clearBuffer = () => {
		buffer = '';
		if (timer) {
			clearTimeout(timer);
			timer = undefined;
		}
	};

	return {
		onChar(ch) {
			// 非可打印单字符不参与（防御组合键）
			if (!ch || ch.length !== 1) {
				return null;
			}
			buffer += ch.toLowerCase();
			// 重置防抖：800ms 无输入清空 buffer
			if (timer) {
				clearTimeout(timer);
			}
			timer = setTimeout(clearBuffer, TYPE_AHEAD_RESET_MS);
			// 命中首个前缀匹配（大小写不敏感）
			const lower = buffer;
			const labels = getLabels();
			for (let i = 0; i < labels.length; i++) {
				if (labels[i].toLowerCase().startsWith(lower)) {
					return i;
				}
			}
			return null;
		},
		reset: clearBuffer,
	};
}
