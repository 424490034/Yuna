/**
 * 全能终端孤儿会话回收核心（纯逻辑，便于单测）
 * 孤儿判定：
 * - 窗口会话：剔除已销毁订阅者后，无任何存活窗口订阅的会话
 * - agent 会话：无存活订阅者且归属窗口已销毁（owner 未知或未提供存活窗口集合时保守保留）
 */

import type { TerminalSessionOrigin } from './terminalSessionScopeCore';

/** 会话回收判定视图（与服务层 Session 实体解耦，仅暴露判定所需能力） */
export type TerminalSessionReapView = {
	/** 会话 id */
	id: string;
	/** 订阅者列表（元素需暴露 isDestroyed 探测能力） */
	subscribers: Iterable<{ isDestroyed(): boolean }>;
	/** 会话来源（缺省按窗口会话语义判定，兼容存量调用） */
	origin?: TerminalSessionOrigin;
	/** 归属窗口 id（agent 会话为创建时的派发窗口；未知为 null） */
	ownerWinId?: string | null;
};

/**
 * 计算应回收的孤儿会话 id 列表（保持输入顺序）
 * 孤儿判定：剔除已销毁订阅者后，存活订阅者数量为 0；
 * agent 会话额外要求归属窗口已销毁（aliveWinIds 提供时判定；未提供时保守保留）
 */
export function selectOrphanTerminalSessionIds(
	views: Iterable<TerminalSessionReapView>,
	aliveWinIds?: ReadonlySet<string>,
): string[] {
	const orphans: string[] = [];
	for (const view of views) {
		// 统计存活订阅者数量
		let liveCount = 0;
		for (const subscriber of view.subscribers) {
			if (!subscriber.isDestroyed()) {
				liveCount += 1;
			}
		}
		if (liveCount > 0) {
			continue;
		}
		// info agent 会话按归属窗口存活判定：owner 存活或未知时保守保留（防误杀 agent 后台任务读输出）
		if (view.origin === 'agent') {
			const owner = view.ownerWinId ?? null;
			if (!owner || !aliveWinIds || aliveWinIds.has(owner)) {
				continue;
			}
			orphans.push(view.id);
			continue;
		}
		orphans.push(view.id);
	}
	return orphans;
}
