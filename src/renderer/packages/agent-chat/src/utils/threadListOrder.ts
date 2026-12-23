/**
 * 线程列表排序/分组工具：全序比较器保证排序稳定，并支持空闲期提交。
 */

import type { ThreadInfo } from '../types/threadTypes';

/** 线程排序全序比较：置顶 > 更新时间 > 创建时间 > 标题 > id */
export function compareThreadRows(a: ThreadInfo, b: ThreadInfo): number {
	// 置顶会话始终排在前面
	const pinnedDiff = Number(b.pinned ?? false) - Number(a.pinned ?? false);
	if (pinnedDiff !== 0) {
		return pinnedDiff;
	}
	// 最近更新优先
	const updatedDiff = b.updatedAt - a.updatedAt;
	if (updatedDiff !== 0) {
		return updatedDiff;
	}
	// 更新时间相同回落创建时间
	const createdDiff = (b.createdAt ?? 0) - (a.createdAt ?? 0);
	if (createdDiff !== 0) {
		return createdDiff;
	}
	// 再按标题保证可预期顺序
	const titleDiff = a.title.localeCompare(b.title);
	if (titleDiff !== 0) {
		return titleDiff;
	}
	// 最后以 id 兜底，形成全序（并发刷新顺序不影响结果）
	return a.id.localeCompare(b.id);
}

/** 判定两组线程行的 id 顺序是否一致 */
export function threadOrderEqual(a: readonly ThreadInfo[], b: readonly ThreadInfo[]): boolean {
	if (a === b) {
		return true;
	}
	if (a.length !== b.length) {
		return false;
	}
	for (let i = 0; i < a.length; i += 1) {
		if (a[i]?.id !== b[i]?.id) {
			return false;
		}
	}
	return true;
}

/** 稳定排序线程行：不修改入参，顺序未变时复用原数组引用 */
export function sortThreadRows(rows: ThreadInfo[]): ThreadInfo[] {
	if (rows.length < 2) {
		return rows;
	}
	const sorted = [...rows].sort(compareThreadRows);
	return threadOrderEqual(rows, sorted) ? rows : sorted;
}

/**
 * 在空闲期执行线程排序提交，返回取消函数。
 * 交互期间不抢占主线程；窗口不可见（空闲回调不触发）时由超时兜底。
 */
export function scheduleThreadOrderCommit(task: () => void, timeoutMs = 200): () => void {
	// 浏览器空闲回调可用时优先使用
	if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
		const idleId = window.requestIdleCallback(() => task(), { timeout: Math.max(timeoutMs, 50) });
		return () => window.cancelIdleCallback?.(idleId);
	}
	// 无空闲调度能力时退化为短延迟定时器
	const timer = setTimeout(task, timeoutMs);
	return () => clearTimeout(timer);
}
