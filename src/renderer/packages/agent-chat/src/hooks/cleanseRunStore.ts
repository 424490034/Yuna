/**
 * 清理修复运行态外部 store（CL5）
 * 主进程 cleanse 事件经 useStreamingChat 写入；状态卡/完成卡订阅当前线程快照。
 */
import { useSyncExternalStore } from 'react';
import type { CleanseRunSnapshot } from '../types/cleanseTypes';

// info per-thread 清理运行态（完成/失败后保留，用户关闭时清除）
const cleanseStateByThread = new Map<string, CleanseRunSnapshot>();
// info 订阅者集合（写入/清除时通知）
const listeners = new Set<() => void>();

/** 通知订阅者 */
function notify(): void {
	for (const listener of listeners) {
		listener();
	}
}

/** 订阅 store 变更（useSyncExternalStore 用） */
export function subscribeCleanseRunState(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 写入线程清理运行态 */
export function setCleanseRunState(threadId: string, state: CleanseRunSnapshot): void {
	cleanseStateByThread.set(threadId, { ...state, skipped: [...state.skipped] });
	notify();
}

/** 清除线程清理运行态（用户关闭完成卡/切换线程清理） */
export function clearCleanseRunState(threadId: string): void {
	if (cleanseStateByThread.delete(threadId)) {
		notify();
	}
}

/** 读取线程清理运行态（不订阅；无返回 null） */
export function readCleanseRunState(threadId: string | null | undefined): CleanseRunSnapshot | null {
	if (!threadId) {
		return null;
	}
	// info getSnapshot 必须返回稳定引用（不做拷贝），否则 useSyncExternalStore 会判定持续变化
	return cleanseStateByThread.get(threadId) ?? null;
}

/** 订阅指定线程清理运行态（无状态返回 null） */
export function useCleanseRunStatus(threadId: string | null | undefined): CleanseRunSnapshot | null {
	return useSyncExternalStore(
		subscribeCleanseRunState,
		() => readCleanseRunState(threadId),
		() => null,
	);
}
