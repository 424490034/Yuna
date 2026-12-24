/**
 * 请求诊断外部 store：主进程 request_trace 推送写入，done/error 终态标记结束。
 * 结束的追踪保留在 store 中，供连接线收起后继续展示静默提示；新请求以更大 id 覆盖。
 */
import { useSyncExternalStore } from 'react';
import type { RequestTraceSnapshot } from '../types/ipcTypes';
import { hasRequestNote } from '../utils/requestTracePhase';

// per-thread 请求诊断快照
const traceByThread = new Map<string, RequestTraceSnapshot>();
// 订阅者集合
const listeners = new Set<() => void>();

/** 通知订阅者 */
function notify(): void {
	for (const listener of listeners) {
		listener();
	}
}

/** 订阅 store 变更（useSyncExternalStore 用） */
export function subscribeRequestTrace(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 写入线程请求诊断快照（request_trace 推送分发处调用） */
export function setRequestTrace(threadId: string, trace: RequestTraceSnapshot): void {
	traceByThread.set(threadId, trace);
	notify();
}

/** 标记线程请求诊断结束（done/error 终态；已结束则忽略） */
export function endRequestTrace(threadId: string, at: number): void {
	const current = traceByThread.get(threadId);
	if (!current || current.endedAt !== undefined) {
		return;
	}
	traceByThread.set(threadId, { ...current, endedAt: at });
	notify();
}

/** 清除线程请求诊断（线程删除/切换清理时调用） */
export function clearRequestTrace(threadId: string): void {
	if (traceByThread.delete(threadId)) {
		notify();
	}
}

/** 读取线程请求诊断快照（不订阅；无返回 null） */
export function readRequestTrace(threadId: string | null | undefined): RequestTraceSnapshot | null {
	if (!threadId) {
		return null;
	}
	return traceByThread.get(threadId) ?? null;
}

/** 订阅线程请求诊断快照（无返回 null，零痕迹） */
export function useRequestTrace(threadId: string | null | undefined): RequestTraceSnapshot | null {
	return useSyncExternalStore(
		subscribeRequestTrace,
		() => readRequestTrace(threadId),
		() => null,
	);
}

/** 连接线行是否需要挂载：存活追踪，或带异常记录的落定追踪（保留静默提示） */
export function useRequestLineMounted(threadId: string | null | undefined): boolean {
	return useSyncExternalStore(
		subscribeRequestTrace,
		() => {
			const trace = readRequestTrace(threadId);
			return trace != null && (trace.endedAt === undefined || hasRequestNote(trace));
		},
		() => false,
	);
}
