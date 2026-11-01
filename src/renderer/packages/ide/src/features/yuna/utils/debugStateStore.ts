// info 调试状态外部 store：主进程 ide_dap_state 推送事件写入，Dock 面板（下一批）订阅消费
// info 本期仅做数据面：会话快照全量收敛 + 活跃会话状态 + 终态清理，无可见 UI

import { useSyncExternalStore } from 'react';
import type { IdeDapSessionSnapshot, IdeDapStateKind } from '../types/ipcTypes';

/** ide_dap_state 事件载荷（useStreamingChat 事件分发处传入） */
export interface IdeDapStateEvent {
	/** 聊天线程 id */
	threadId: string;
	/** DAP 会话 id */
	sessionId: string;
	/** 变更种类 */
	kind: IdeDapStateKind;
	/** 停止原因 */
	stopReason?: string;
	/** DAP 线程号 */
	dapThreadId?: number;
	/** 停止帧 */
	frameId?: number;
	/** 停止源文件 */
	source?: string;
	/** 停止行号 */
	line?: number;
	/** 停止列号 */
	column?: number;
	/** 全部会话快照（发送时刻全量） */
	sessions: IdeDapSessionSnapshot[];
}

// info 会话 id → 会话快照（事件携带全量列表，写入时整体重建）
const sessionsById = new Map<string, IdeDapSessionSnapshot>();

// info 会话快照数组缓存（useSyncExternalStore 引用稳定，防重复渲染）
let sessionsCache: IdeDapSessionSnapshot[] = [];

// info 活跃会话 id（最近一次 stopped 的会话；终态/移除时清除）
let activeSessionId: string | null = null;

// info 活跃会话快照缓存（引用稳定）
let activeSessionCache: IdeDapSessionSnapshot | null = null;

// info 订阅者集合（写入时通知）
const listeners = new Set<() => void>();

/** 通知订阅者 */
function notify(): void {
	for (const listener of listeners) {
		listener();
	}
}

/** 按事件携带的全量会话列表重建 store 并收敛活跃会话 */
function rebuildSessions(event: IdeDapStateEvent): void {
	sessionsById.clear();
	for (const session of event.sessions) {
		sessionsById.set(session.id, session);
	}
	sessionsCache = [...sessionsById.values()];
	// info stopped：登记活跃会话；终态：清除对应活跃登记
	if (event.kind === 'stopped') {
		activeSessionId = event.sessionId;
	} else if (
		(event.kind === 'exited' || event.kind === 'terminated') &&
		activeSessionId === event.sessionId
	) {
		activeSessionId = null;
	}
	// info 活跃会话已不在最新列表（终态回收/空闲清理）时兜底清除
	if (activeSessionId !== null && !sessionsById.has(activeSessionId)) {
		activeSessionId = null;
	}
	activeSessionCache = activeSessionId ? sessionsById.get(activeSessionId) ?? null : null;
}

/**
 * 应用 ide_dap_state 事件（useStreamingChat 事件分发处调用）。
 * @param event 状态事件载荷
 */
export function applyIdeDapStateEvent(event: IdeDapStateEvent): void {
	rebuildSessions(event);
	notify();
}

/** 订阅 store 变更（useSyncExternalStore 用） */
export function subscribeDebugState(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** 读取全部会话快照（不订阅） */
export function readDebugSessions(): IdeDapSessionSnapshot[] {
	return sessionsCache;
}

/** 读取活跃会话快照（不订阅；无返回 null） */
export function readActiveDebugSession(): IdeDapSessionSnapshot | null {
	return activeSessionCache;
}

/** 订阅全部会话快照（下一批 Dock 面板消费） */
export function useDebugSessions(): IdeDapSessionSnapshot[] {
	return useSyncExternalStore(subscribeDebugState, readDebugSessions, () => []);
}

/** 订阅活跃会话快照（下一批 Dock 面板消费） */
export function useActiveDebugSession(): IdeDapSessionSnapshot | null {
	return useSyncExternalStore(subscribeDebugState, readActiveDebugSession, () => null);
}
