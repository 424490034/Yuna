/**
 * 会话列表行徽标模型：把 thread/header 数据集中映射为徽标描述。
 * 优先级固定为 Current > Fork > 中断/错误/中止 > Pinned；
 * 同一行最多展示固定数量徽标，超出部分按低优先级裁剪，避免同行堆叠。
 */
import type { ThreadTurnStatus } from '../types/threadTypes';

/** 会话行徽标种类 */
export type ThreadBadgeKind = 'current' | 'fork' | 'interrupted' | 'error' | 'aborted' | 'pinned';

/** 单个徽标描述（仅携带稳定 kind 与 i18n key，不绑定视图） */
export type ThreadBadgeDescriptor = {
	/** 徽标种类（同时用于 DOM class 后缀与 key） */
	kind: ThreadBadgeKind;
	/** 展示文案 i18n key */
	labelKey: string;
};

/** 同行最多展示的徽标数量（低优先级裁剪） */
export const THREAD_BADGE_MAX_VISIBLE = 3;

/** 末轮状态 → 徽标描述（集中映射，缺失/非法值不产出） */
const TURN_STATUS_BADGE: Record<ThreadTurnStatus, ThreadBadgeDescriptor> = {
	interrupted: { kind: 'interrupted', labelKey: 'agent.thread.badgeInterrupted' },
	error: { kind: 'error', labelKey: 'agent.thread.badgeError' },
	aborted: { kind: 'aborted', labelKey: 'agent.thread.badgeAborted' },
};

/** 徽标解析入参（均来自真实线程数据，未提供即视为缺失） */
export type ThreadBadgeInput = {
	/** 是否为当前会话行 */
	isCurrent: boolean;
	/** 是否为 fork 会话行（由真实 forkedFrom 判定） */
	isFork?: boolean;
	/** 末轮状态（缺省表示无可展示状态） */
	turnStatus?: ThreadTurnStatus;
	/** 是否置顶 */
	pinned?: boolean;
};

/** 校验末轮状态是否为受支持值（脏值一律忽略） */
function isThreadTurnStatus(value: unknown): value is ThreadTurnStatus {
	return value === 'interrupted' || value === 'error' || value === 'aborted';
}

/**
 * 解析会话行应展示的徽标（按优先级排序并裁剪）。
 * @param input 线程行数据
 * @returns 徽标描述数组（空数组表示整行无需渲染徽标容器）
 */
export function resolveThreadBadges(input: ThreadBadgeInput): ThreadBadgeDescriptor[] {
	const badges: ThreadBadgeDescriptor[] = [];
	// info Current 始终最高优先级
	if (input.isCurrent) {
		badges.push({ kind: 'current', labelKey: 'agent.thread.badgeCurrent' });
	}
	// info Fork 次之，仅在真实 forkedFrom 存在时进入
	if (input.isFork) {
		badges.push({ kind: 'fork', labelKey: 'agent.thread.badgeFork' });
	}
	// info 末轮状态三者互斥，缺失或非法值不渲染
	if (input.turnStatus && isThreadTurnStatus(input.turnStatus)) {
		badges.push(TURN_STATUS_BADGE[input.turnStatus]);
	}
	// info Pinned 优先级最低，堆叠超限时优先裁剪
	if (input.pinned) {
		badges.push({ kind: 'pinned', labelKey: 'agent.thread.badgePinned' });
	}
	return badges.slice(0, THREAD_BADGE_MAX_VISIBLE);
}
