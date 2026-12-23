// info 自动重试进行态外部 store：主进程 auto_retry 推送写入，done/error 终态清除
// info 数据源：唯一条结构化事件，保证同一线程同一时刻只保留一条重试状态行

import { useSyncExternalStore } from 'react';
import type { AutoRetryReason } from '../types/ipcTypes';

/** 自动重试进行态快照（渲染所需最小形状） */
export type AutoRetryStatusSnapshot = {
	/** 当前第几次重试（1 起） */
	attempt: number;
	/** 自动重试上限 */
	maxAttempts: number;
	/** 重试原因码 */
	reason: AutoRetryReason;
	/** 预计恢复时间（epoch 毫秒；缺失时无倒计时） */
	deadlineEpochMs?: number;
};

// info per-thread 自动重试进行态（事件写入；终态清除）
const retryStateByThread = new Map<string, AutoRetryStatusSnapshot>();
// info 订阅者集合（写入/清除时通知）
const listeners = new Set<() => void>();

/** 通知订阅者 */
function notify(): void {
	for (const listener of listeners) {
		listener();
	}
}

/** 订阅 store 变更（useSyncExternalStore 用） */
export function subscribeAutoRetryStatus(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 写入线程自动重试进行态（auto_retry 推送事件分发处调用） */
export function setAutoRetryStatus(threadId: string, state: AutoRetryStatusSnapshot): void {
	retryStateByThread.set(threadId, { ...state });
	notify();
}

/** 清除线程自动重试进行态（done/error 终态或退避结束时调用） */
export function clearAutoRetryStatus(threadId: string): void {
	if (retryStateByThread.delete(threadId)) {
		notify();
	}
}

/** 读取线程自动重试进行态（不订阅；无返回 null） */
export function readAutoRetryStatus(threadId: string | null | undefined): AutoRetryStatusSnapshot | null {
	if (!threadId) {
		return null;
	}
	return retryStateByThread.get(threadId) ?? null;
}

/** 订阅指定线程自动重试进行态（线程无状态返回 null，零痕迹） */
export function useAutoRetryStatus(threadId: string | null | undefined): AutoRetryStatusSnapshot | null {
	return useSyncExternalStore(
		subscribeAutoRetryStatus,
		() => readAutoRetryStatus(threadId),
		() => null
	);
}
