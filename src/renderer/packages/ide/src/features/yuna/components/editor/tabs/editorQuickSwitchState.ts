/**
 * editorQuickSwitchState — Ctrl+Tab 快速切换键序状态机（纯状态，无 React）。
 *
 * 键序语义：Ctrl 按下 → 弹出 MRU 列表并选中「上一个编辑器」（MRU 次位）→
 * 按住期间 Tab/Shift+Tab 循环移动 → 释放 Ctrl 确认当前项 → Esc 取消。
 * 单编辑器列表按下同样进入 holding（选中唯一项）；空列表不进入 holding。
 */

/** 状态机阶段 */
export type QuickSwitchPhase = 'idle' | 'holding';

/** 状态机输入面（MRU tab id 列表，首=最近使用） */
export interface QuickSwitchMachine {
	/** Ctrl 按下（idle → holding；空列表保持 idle） */
	onModifierDown(): void;
	/** Ctrl 释放（holding → 确认当前项并回 idle；返回被确认的 tab id 列表） */
	onModifierUp(): string[];
	/** Tab/Shift+Tab 循环移动选中项（返回移动后的 tab id；idle 态无操作返回 null） */
	navigate(direction: 1 | -1): string | null;
	/** Esc 取消（回 idle，不产生确认） */
	cancel(): void;
	/** 当前阶段 */
	phase(): QuickSwitchPhase;
	/** 当前选中索引 */
	activeIndex(): number;
	/** 当前列表 */
	items(): readonly string[];
}

/** 创建键序状态机 */
export function createQuickSwitchMachine(items: readonly string[]): QuickSwitchMachine {
	// 状态：阶段 + 选中索引（闭包持有，纯函数式推进）
	let phase: QuickSwitchPhase = 'idle';
	let index = 0;

	return {
		onModifierDown() {
			if (phase !== 'idle' || items.length === 0) {
				return;
			}
			phase = 'holding';
			// 上一个编辑器语义：MRU 次位；单编辑器列表取唯一项
			index = items.length > 1 ? 1 : 0;
		},
		onModifierUp() {
			if (phase !== 'holding') {
				return [];
			}
			const accepted = [items[index]];
			phase = 'idle';
			index = 0;
			return accepted;
		},
		navigate(direction) {
			if (phase !== 'holding' || items.length === 0) {
				return null;
			}
			// 循环回绕（官方 quickNavigate 列表循环语义）
			index = (index + direction + items.length) % items.length;
			return items[index];
		},
		cancel() {
			phase = 'idle';
			index = 0;
		},
		phase() {
			return phase;
		},
		activeIndex() {
			return index;
		},
		items() {
			return items;
		},
	};
}
