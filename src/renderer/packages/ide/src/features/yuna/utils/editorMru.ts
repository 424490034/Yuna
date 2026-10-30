/**
 * editorMru：最近使用标签（MRU）栈纯逻辑。
 * 供编辑器标签切换键位（Ctrl+Tab / Ctrl+Shift+Tab）消费：
 * 激活时置顶去重、容量截断、循环游标切换（跳过已关闭 tab）、关闭时批量清理。
 */

/** MRU 栈容量（与最近关闭编辑器栈一致的上限） */
export const EDITOR_MRU_MAX_LEN = 20;

/**
 * 激活 tab 登记到 MRU 栈顶：去重置顶，超容量从栈底截断。
 *
 * @param stack 当前 MRU 栈（首元素=最近激活）
 * @param tabId 本次激活的 tab id
 * @param maxLen 栈容量上限
 * @returns 新栈（原数组不被修改）
 */
export function pushMru(stack: string[], tabId: string, maxLen: number = EDITOR_MRU_MAX_LEN): string[] {
	if (!tabId) {
		return stack;
	}
	const next = [tabId, ...stack.filter((id) => id !== tabId)];
	return next.length > maxLen ? next.slice(0, maxLen) : next;
}

/**
 * 求循环切换目标：从当前 tab 出发按方向取栈中下/上一个仍打开的 tab。
 * 栈中残留的已关闭 tab 一律跳过；仅剩当前 tab 有效时返回 null（无可切换目标）。
 *
 * @param stack MRU 栈（首元素=最近激活）
 * @param currentTabId 当前激活 tab id
 * @param openTabIds 当前仍打开的 tab id 集合
 * @param direction 搜索方向：1=下一个（栈序向后），-1=上一个（栈序向前）
 * @returns 目标 tab id；无可切换目标返回 null
 */
function cycleMru(
	stack: string[],
	currentTabId: string | null,
	openTabIds: ReadonlySet<string>,
	direction: 1 | -1
): string | null {
	// 仅保留仍打开的有效项（跳过已关闭残留）
	const live = stack.filter((id) => openTabIds.has(id));
	if (live.length === 0) {
		return null;
	}
	// 当前不在有效集合（首切/悬空）：直接落最近激活项；仅剩当前自己时无目标
	if (currentTabId == null || !openTabIds.has(currentTabId)) {
		return live[0] ?? null;
	}
	const curIdx = live.indexOf(currentTabId);
	const nextIdx = (curIdx + direction + live.length) % live.length;
	const target = live[nextIdx];
	// 仅当前一项有效时目标回落自身，视作无切换目标
	return target === currentTabId ? null : target;
}

/**
 * 切到最近使用的下一个标签（Ctrl+Tab 语义：跳过已关闭，循环回绕）。
 */
export function nextMru(
	stack: string[],
	currentTabId: string | null,
	openTabIds: readonly string[]
): string | null {
	return cycleMru(stack, currentTabId, new Set(openTabIds), 1);
}

/**
 * 切到最近使用的上一个标签（Ctrl+Shift+Tab 语义：跳过已关闭，循环回绕）。
 */
export function prevMru(
	stack: string[],
	currentTabId: string | null,
	openTabIds: readonly string[]
): string | null {
	return cycleMru(stack, currentTabId, new Set(openTabIds), -1);
}

/**
 * 关闭 tab 后批量移出 MRU 栈（栈顺序保持不变）。
 *
 * @param stack MRU 栈
 * @param closedTabIds 本次关闭的 tab id 列表
 * @returns 清理后的栈
 */
export function removeFromMru(stack: string[], closedTabIds: readonly string[]): string[] {
	if (closedTabIds.length === 0) {
		return stack;
	}
	const closed = new Set(closedTabIds);
	return stack.filter((id) => !closed.has(id));
}
