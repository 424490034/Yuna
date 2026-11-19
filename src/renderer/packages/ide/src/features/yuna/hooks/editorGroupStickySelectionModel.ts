/**
 * editorGroupStickySelectionModel：分组钉住区（sticky）与多选（selection）模型纯函数集。
 * 规则语义：stick=pin+入钉住区（区首在 tab 栏最左）；组内拖拽跨边界自动增减钉住计数；
 * 多选集合首位恒为活动编辑器；Ctrl 切换 / Shift 范围选 / 无修饰 MOUSE_UP 清除。
 */

/** 分组模型：组内 tab 引用序列 + 活动编辑器 + 最近使用栈 + 预览/固定/钉住标记 */
export interface EditorGroupModel {
	id: string;
	tabIds: string[];
	activeTabId: string | null;
	mru: string[];
	/** 组内预览态 tab id（null=无预览；enablePreview 开启时新开替换预览） */
	previewTabId?: string | null;
	/** 组内 pinned tab id 集合（排序置顶、不被预览替换、批量关闭保留） */
	pinnedTabIds?: string[];
	/** 组内 sticky 钉住区有序集合（区首在 tab 栏最左；stick 语义 = pin + 入区） */
	stickyTabIds?: string[];
	/** 组内多选集合（首位=活动编辑器；Ctrl 切换/Shift 范围选，无修饰键 MOUSE_UP 清除） */
	selectedTabIds?: string[];
	/** 组锁定：锁定组不接收新打开的编辑器（打开路由回落第一个未锁定组，全锁定时新建组） */
	locked?: boolean;
}

/**
 * sticky 移动边界联动（纯函数）：组内 tab 拖拽换位时按边界规则求新的 sticky 计数。
 * 语义：钉住区计数边界为 stickyCount，index < stickyCount 即钉住区成员；
 * sticky 位拖出（toIndex 越过边界）计数减一；普通位拖入（toIndex <= 边界）计数加一；
 * 区内/区外互移不动计数。
 */
export function computeStickyMoveAdjust(fromIndex: number, toIndex: number, stickyCount: number): number {
	// 边界判定：index < stickyCount 即在钉住区
	const isStickyFrom = fromIndex < stickyCount;
	// toIndex <= 边界视为拖入钉住区
	const isStickyTo = toIndex < stickyCount || (toIndex === stickyCount && !isStickyFrom);
	if (isStickyFrom && !isStickyTo) return stickyCount - 1;
	if (!isStickyFrom && isStickyTo) return stickyCount + 1;
	return stickyCount;
}

/** sticky 集合归一（纯函数）：去重 + 过滤非成员 + 按 tabIds 序排列（钉住区有序不变量） */
export function normalizeStickyTabIds(stickyTabIds: readonly string[], tabIds: readonly string[]): string[] {
	const tabSet = new Set(tabIds);
	const seen = new Set<string>();
	const unique = stickyTabIds.filter((t) => {
		if (seen.has(t) || !tabSet.has(t)) return false;
		seen.add(t);
		return true;
	});
	return [...unique].sort((a, b) => tabIds.indexOf(a) - tabIds.indexOf(b));
}

/** 关闭 tab 的 sticky 集合清理（纯函数）：移除被关闭成员，其余保持顺序 */
export function computeStickyCloseCleanup(stickyTabIds: readonly string[], closedTabId: string): string[] {
	return stickyTabIds.filter((t) => t !== closedTabId);
}

/**
 * 多选切换（纯函数，Ctrl/Cmd+左键语义）：已选中则移除（活动位回落选中集次位）；
 * 未选中则追加；活动 tab 始终占据 selection 首位（selection[0]=active 不变量）；
 * 切换到空集时保留活动单选形态（不取消最后一个选中）。
 */
export function computeToggleSelection(
	selection: readonly string[],
	tabId: string,
	activeTabId: string | null
): string[] {
	if (selection.includes(tabId)) {
		const rest = selection.filter((t) => t !== tabId);
		// 不取消最后一个选中：空集回落活动单选形态
		return rest.length > 0 ? rest : activeTabId != null ? [activeTabId] : [];
	}
	// 追加：active 恒居选中集首位（activeTabId 空时退化为纯追加）
	const withoutActive = selection.filter((t) => t !== activeTabId);
	return activeTabId != null ? [activeTabId, ...withoutActive, tabId] : [...selection, tabId];
}

/**
 * 范围选（纯函数，Shift+左键语义）：anchor 到目标闭区间展开（按 tabIds 序），
 * 目标成为活动编辑器占 selection 首位；anchor 缺省由调用方回落活动 tab。
 */
export function computeRangeSelection(
	tabIds: readonly string[],
	targetTabId: string,
	anchorTabId: string | null
): string[] {
	const from = anchorTabId != null ? tabIds.indexOf(anchorTabId) : -1;
	const to = tabIds.indexOf(targetTabId);
	if (to < 0) return targetTabId ? [targetTabId] : [];
	const start = from < 0 ? to : Math.min(from, to);
	const end = from < 0 ? to : Math.max(from, to);
	const members = tabIds.slice(start, end + 1);
	// 目标为活动占首位，其余按序
	return [targetTabId, ...members.filter((t) => t !== targetTabId)];
}

/**
 * 取消单个选中（纯函数，Ctrl 点已选中项语义）：返回新的活动 tab 与选中集；
 * 取消活动 tab 时活动位回落选中集次位（MRU 次选语义）；仅剩一项时不允许取消到空。
 */
export function computeUnselectEditor(
	selection: readonly string[],
	tabId: string
): { activeTabId: string; selection: string[] } {
	// selection[0] 即活动 tab（首位=active 不变量）
	const rest = selection.filter((t) => t !== tabId);
	if (tabId === selection[0]) {
		// 活动被取消：次位接管
		const nextActive = rest[0] ?? tabId;
		return { activeTabId: nextActive, selection: rest.length > 0 ? rest : [tabId] };
	}
	return { activeTabId: selection[0], selection: rest.length > 0 ? rest : [selection[0]] };
}

/** MOUSE_UP 清除判定（纯函数）：无 Ctrl/Cmd 与 Shift 修饰且选中数 > 1 时清除多选 */
export function shouldClearSelectionOnMouseUp(ctrlKey: boolean, shiftKey: boolean, selectionCount: number): boolean {
	return !ctrlKey && !shiftKey && selectionCount > 1;
}
