/**
 * 全能终端孤儿会话回收核心（纯逻辑，便于单测）
 * 孤儿判定：剔除已销毁订阅者后，无任何存活窗口订阅的会话
 */

/** 会话回收判定视图（与服务层 Session 实体解耦，仅暴露判定所需能力） */
export type TerminalSessionReapView = {
	/** 会话 id */
	id: string;
	/** 订阅者列表（元素需暴露 isDestroyed 探测能力） */
	subscribers: Iterable<{ isDestroyed(): boolean }>;
};

/**
 * 计算应回收的孤儿会话 id 列表（保持输入顺序）
 * 孤儿判定：剔除已销毁订阅者后，存活订阅者数量为 0
 */
export function selectOrphanTerminalSessionIds(views: Iterable<TerminalSessionReapView>): string[] {
	const orphans: string[] = [];
	for (const view of views) {
		// 统计存活订阅者数量
		let liveCount = 0;
		for (const subscriber of view.subscribers) {
			if (!subscriber.isDestroyed()) {
				liveCount += 1;
			}
		}
		if (liveCount === 0) {
			orphans.push(view.id);
		}
	}
	return orphans;
}
