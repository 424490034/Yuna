// info 循环运行态外部 store（AK5 数据源）：模块级单例 + useSyncExternalStore 订阅
// info 数据源：主进程 loop_state 推送事件（经 useStreamingChat 事件分发写入）；
// info 主进程接线前 store 恒空，状态行零痕迹（缺口已在任务报告说明）

import { useSyncExternalStore } from 'react';
import type { LoopStatusSnapshot } from '../components/panel/ComposerLoopStatusBar';

// info per-thread 循环运行态（loop_state 事件写入；停轮清除）
const loopStateByThread = new Map<string, LoopStatusSnapshot>();
// info 订阅者集合（写入/清除时通知）
const listeners = new Set<() => void>();

/** 通知订阅者 */
function notify(): void {
	for (const listener of listeners) {
		listener();
	}
}

/** 订阅 store 变更（useSyncExternalStore 用） */
export function subscribeLoopRunState(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 写入线程循环运行态（loop_state 推送事件分发处调用） */
export function setLoopRunState(threadId: string, state: LoopStatusSnapshot): void {
	loopStateByThread.set(threadId, { ...state });
	notify();
}

/** 清除线程循环运行态（循环结束/停止时调用） */
export function clearLoopRunState(threadId: string): void {
	if (loopStateByThread.delete(threadId)) {
		notify();
	}
}

/** 读取线程循环运行态（不订阅；无返回 null） */
export function readLoopRunState(threadId: string | null | undefined): LoopStatusSnapshot | null {
	if (!threadId) {
		return null;
	}
	return loopStateByThread.get(threadId) ?? null;
}

/** 订阅指定线程循环运行态（线程无状态返回 null，零痕迹） */
export function useLoopRunStatus(threadId: string | null | undefined): LoopStatusSnapshot | null {
	return useSyncExternalStore(
		subscribeLoopRunState,
		() => readLoopRunState(threadId),
		() => null
	);
}
