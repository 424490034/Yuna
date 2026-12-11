/**
 * 终端空闲会话回收核心（纯逻辑，便于单测）
 *
 * 语义（「终端会话空闲回收」设置，默认 10 分钟）：
 * - 有存活订阅者的会话永不被空闲回收（用户正看着）
 * - 无存活订阅者的会话按 lastActivity 空闲判定：超过 idleMs 才回收
 * - agent 会话额外要求归属窗口已销毁（owner 存活或未知时保守保留，防误杀 agent 后台任务读输出）
 * - idleMs <= 0 视为禁用空闲回收（返回空列表）
 * - lastActivity 未知（null/undefined）时会话立即视为空闲期满（防御旧数据/脏数据长期驻留）
 */

import type { TerminalSessionOrigin } from './terminalSessionScopeCore';

/** 会话空闲判定视图（与服务层 Session 实体解耦） */
export type TerminalSessionIdleView = {
	/** 会话 id */
	id: string;
	/** 订阅者列表（元素需暴露 isDestroyed 探测能力） */
	subscribers: Iterable<{ isDestroyed(): boolean }>;
	/** 会话来源（缺省按窗口会话语义判定） */
	origin?: TerminalSessionOrigin;
	/** 归属窗口 id（agent 会话为创建时的派发窗口；未知为 null） */
	ownerWinId?: string | null;
	/** 最近活动时间（epoch 毫秒；输出/订阅变化时刷新；未知为 null） */
	lastActivity: number | null;
};

/**
 * 计算空闲超时应回收的会话 id 列表（保持输入顺序）
 * @param views 会话视图
 * @param idleMs 空闲阈值毫秒（<=0 禁用）
 * @param now 当前时间（epoch 毫秒）
 */
export function selectIdleTerminalSessionIds(
	views: Iterable<TerminalSessionIdleView>,
	idleMs: number,
	now: number,
): string[] {
	const ids: string[] = [];
	if (!Number.isFinite(idleMs) || idleMs <= 0) {
		return ids;
	}
	for (const view of views) {
		// 有存活订阅者：用户正在使用，永不回收
		let liveCount = 0;
		for (const subscriber of view.subscribers) {
			if (!subscriber.isDestroyed()) {
				liveCount += 1;
			}
		}
		if (liveCount > 0) {
			continue;
		}
		// agent 会话：归属窗口存活或未知时保守保留
		if (view.origin === 'agent') {
			const owner = view.ownerWinId ?? null;
			if (!owner) {
				continue;
			}
		}
		// 空闲判定：lastActivity 未知时立即视为期满（防脏数据驻留）
		const last = view.lastActivity;
		if (last === null || last === undefined || !Number.isFinite(last)) {
			ids.push(view.id);
			continue;
		}
		if (now - last >= idleMs) {
			ids.push(view.id);
		}
	}
	return ids;
}
