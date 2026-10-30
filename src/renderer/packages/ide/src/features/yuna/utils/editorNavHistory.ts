/**
 * editorNavHistory：编辑器跨位置跳转导航历史纯逻辑。
 * 供前进/后退键位（Alt+← / Alt+→）消费：跳转前把当前位置入栈，
 * 回退/前进按游标移动；入栈时前进历史作废（与浏览器语义一致）。
 */

/** 导航条目：目标文件相对路径 + 1-based 行列（rootKey 区分参考项目归属） */
export interface NavHistoryEntry {
	/** 文件相对路径（正斜杠归一） */
	rel: string;
	/** 1-based 行号 */
	line: number;
	/** 1-based 列号（UTF-16） */
	column: number;
	/** 归属项目根 key（缺省主项目） */
	rootKey?: string;
}

/** 导航历史容量上限 */
export const MAX_NAV_HISTORY_LEN = 50;

/**
 * 判定两位置是否同位（rel + line + column 相同；rootKey 不参与去重）。
 */
function samePosition(a: NavHistoryEntry, b: NavHistoryEntry): boolean {
	return a.rel === b.rel && a.line === b.line && a.column === b.column;
}

/**
 * 跳转前入栈当前位置：
 * 游标不在栈顶时截断游标之后的条目（前进历史作废）；同位去重；超容量从栈头截断。
 *
 * @param stack 当前导航栈
 * @param entry 跳转前当前位置
 * @param cursor 当前游标（指向栈中所在位置；悬空由调用方夹取）
 * @param maxLen 容量上限
 * @returns 新栈与新游标（原数组不被修改）
 */
export function pushNavEntry(
	stack: NavHistoryEntry[],
	entry: NavHistoryEntry,
	cursor: number,
	maxLen: number = MAX_NAV_HISTORY_LEN
): { stack: NavHistoryEntry[]; cursor: number } {
	// 游标悬空（栈已变化）时按栈尾夹取
	const safeCursor = Math.max(0, Math.min(cursor, stack.length - 1));
	// 同位去重：不重复记录当前位置
	const top = stack[safeCursor];
	if (top && samePosition(top, entry)) {
		return { stack, cursor: safeCursor };
	}
	// 截断游标之后的前进历史再追加
	const truncated = stack.slice(0, safeCursor + 1);
	truncated.push(entry);
	// 容量截断：从栈头丢弃最旧条目
	const overflow = truncated.length - maxLen;
	const next = overflow > 0 ? truncated.slice(overflow) : truncated;
	return { stack: next, cursor: next.length - 1 };
}

/**
 * 回退（Alt+←）：游标前移一位并返回目标条目；栈头时无效返回 null。
 *
 * @returns 新游标与目标条目；无可回退位置返回 null
 */
export function navBack(
	stack: NavHistoryEntry[],
	cursor: number
): { cursor: number; target: NavHistoryEntry } | null {
	if (stack.length === 0) {
		return null;
	}
	const safeCursor = Math.max(0, Math.min(cursor, stack.length - 1));
	if (safeCursor <= 0) {
		return null;
	}
	return { cursor: safeCursor - 1, target: stack[safeCursor - 1] };
}

/**
 * 前进（Alt+→）：游标后移一位并返回目标条目；栈尾时无效返回 null。
 *
 * @returns 新游标与目标条目；无可前进位置返回 null
 */
export function navForward(
	stack: NavHistoryEntry[],
	cursor: number
): { cursor: number; target: NavHistoryEntry } | null {
	if (stack.length === 0) {
		return null;
	}
	const safeCursor = Math.max(0, Math.min(cursor, stack.length - 1));
	if (safeCursor >= stack.length - 1) {
		return null;
	}
	return { cursor: safeCursor + 1, target: stack[safeCursor + 1] };
}
