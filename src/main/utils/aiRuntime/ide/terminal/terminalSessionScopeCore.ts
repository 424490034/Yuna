/**
 * terminalSessionScopeCore — 终端会话归属可见性核心（纯逻辑，便于单测）。
 *
 * 窗口级终端隔离语义：
 * - agent 会话（origin='agent'）对任意窗口可见（全能终端窗口的"全能"定位：可监视/关闭 agent 终端）
 * - 窗口会话（origin='window'）仅归属创建窗口可见（editor 面板会话互不联动）
 */

/** 会话来源：window=窗口 UI 创建（editor 面板/全能终端/抽屉）；agent=agent 工具创建 */
export type TerminalSessionOrigin = 'window' | 'agent';

/** 会话归属视图（与服务层 Session 实体解耦，仅暴露判定所需字段） */
export type TerminalSessionScopeView = {
	/** 会话来源 */
	origin: TerminalSessionOrigin;
	/** 归属窗口 id（agent 会话为创建时的派发窗口；未知为 null） */
	ownerWinId: string | null;
};

/** 窗口可见性判定：agent 会话任意窗口可见；窗口会话仅归属窗口可见 */
export function isTerminalSessionVisibleToWindow(
	scope: TerminalSessionScopeView,
	yunaWinId: string,
): boolean {
	if (scope.origin === 'agent') {
		return true;
	}
	return scope.ownerWinId !== null && scope.ownerWinId === yunaWinId;
}

/** 会话列表按窗口过滤（仅保留 agent 会话与归属窗口会话，保持输入顺序） */
export function filterTerminalSessionsForWindow<T extends TerminalSessionScopeView>(
	items: readonly T[],
	yunaWinId: string,
): T[] {
	return items.filter((item) => isTerminalSessionVisibleToWindow(item, yunaWinId));
}
