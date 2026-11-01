// info 调试状态外部 store：主进程 ide_dap_state / ide_debug_result 推送事件写入，Dock 面板订阅消费
// info 会话快照全量收敛 + 活跃/选中态 + 断点快照（按线程/文件）+ 最近一次调试结果

import { useSyncExternalStore } from 'react';
import type { DapBreakpointItem } from '../apis/dap';
import type { IdeDapSessionSnapshot, IdeDapStateKind, IdeDebugResultPayload } from '../types/ipcTypes';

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

/** 最近一次调试结果快照（ide_debug_result 事件收敛） */
export interface DebugResultSnapshot {
	/** 聊天线程 id（缺省为空串） */
	threadId: string;
	/** 调试 action 名 */
	action: string;
	/** 结构化视图载荷 */
	view: unknown;
	/** 到达时间戳（毫秒） */
	at: number;
}

// info 会话 id → 会话快照（事件携带全量列表，写入时整体重建）
const sessionsById = new Map<string, IdeDapSessionSnapshot>();
// info 会话快照数组缓存（引用稳定，防 useSyncExternalStore 重复渲染）
let sessionsCache: IdeDapSessionSnapshot[] = [];
// info 按线程过滤的会话缓存（写入时失效重建）
const sessionsByThreadCache = new Map<string, IdeDapSessionSnapshot[]>();
// info 活跃会话 id（最近一次 stopped 的会话；终态/移除时清除）
let activeSessionId: string | null = null;
// info 活跃会话快照缓存（引用稳定）
let activeSessionCache: IdeDapSessionSnapshot | null = null;
// info Dock 会话选择器选中态（会话消失时兜底清除）
let selectedSessionId: string | null = null;
// info 最近一次 ide_dap_state 事件（gutter 等同进程消费者据此判断是否需刷新）
let lastDapEvent: IdeDapStateEvent | null = null;
// info 最近一次调试结果（供「最近一次调试结果」区消费）
let lastDebugResult: DebugResultSnapshot | null = null;
// info 线程 id → 断点快照（整体替换）
const breakpointsByThread = new Map<string, DapBreakpointItem[]>();
// info 按线程/文件过滤的断点缓存（写入时失效重建）
const breakpointsByThreadCache = new Map<string, DapBreakpointItem[]>();
const breakpointsByFileCache = new Map<string, DapBreakpointItem[]>();
// info 空集合常量（getServerSnapshot 与无数据场景引用稳定）
const EMPTY_SESSIONS: IdeDapSessionSnapshot[] = [];
const EMPTY_BREAKPOINTS: DapBreakpointItem[] = [];
// info 订阅者集合（写入时通知）
const listeners = new Set<() => void>();

/** 通知订阅者 */
function notify(): void {
	for (const listener of listeners) {
		listener();
	}
}

/**
 * 归一化断点文件绝对路径：统一正斜杠并去除重复分隔符，Windows 盘符路径忽略大小写。
 * @param filePath 原始绝对路径
 */
export function normalizeDapFilePath(filePath: string): string {
	const trimmed = filePath.trim();
	const unified = trimmed.replace(/\\/g, '/').replace(/\/+/g, '/');
	return /^[A-Za-z]:\//.test(unified) ? unified.toLowerCase() : unified;
}

/** 按事件携带的全量会话列表重建 store 并收敛活跃/选中会话 */
function rebuildSessions(event: IdeDapStateEvent): void {
	sessionsById.clear();
	for (const session of event.sessions) {
		sessionsById.set(session.id, session);
	}
	sessionsCache = [...sessionsById.values()];
	sessionsByThreadCache.clear();
	// info stopped：登记活跃会话；终态：清除对应活跃登记
	if (event.kind === 'stopped') {
		activeSessionId = event.sessionId;
	} else if ((event.kind === 'exited' || event.kind === 'terminated') && activeSessionId === event.sessionId) {
		activeSessionId = null;
	}
	// info 活跃会话已不在最新列表（终态回收/空闲清理）时兜底清除
	if (activeSessionId !== null && !sessionsById.has(activeSessionId)) {
		activeSessionId = null;
	}
	activeSessionCache = activeSessionId ? sessionsById.get(activeSessionId) ?? null : null;
	// info 选中会话被移除时清除选择，避免 Dock 展示陈旧会话
	if (selectedSessionId !== null && !sessionsById.has(selectedSessionId)) {
		selectedSessionId = null;
	}
}

/**
 * 应用 ide_dap_state 事件（useStreamingChat 事件分发处调用）。
 * @param event 状态事件载荷
 */
export function applyIdeDapStateEvent(event: IdeDapStateEvent): void {
	lastDapEvent = event;
	rebuildSessions(event);
	notify();
}

/**
 * 应用 ide_debug_result 事件（useStreamingChat 事件分发处调用）。
 * @param payload 调试结果事件载荷
 */
export function applyDebugResultEvent(payload: IdeDebugResultPayload): void {
	lastDebugResult = {
		threadId: payload.threadId ?? '',
		action: payload.action ?? '',
		view: payload.view,
		at: Date.now(),
	};
	notify();
}

/**
 * 设置 Dock 会话选择器中选中的会话。
 * @param sessionIdOrNull 会话 id；null 表示清空选择
 */
export function selectDebugSession(sessionIdOrNull: string | null): void {
	selectedSessionId = sessionIdOrNull;
	notify();
}

/**
 * 写入指定线程的断点快照（整体替换）。
 * @param threadId 聊天线程 id
 * @param items 最新断点列表
 */
export function applyDapBreakpoints(threadId: string, items: DapBreakpointItem[]): void {
	breakpointsByThread.set(threadId, [...items]);
	breakpointsByThreadCache.clear();
	breakpointsByFileCache.clear();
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
export const readDebugSessions = (): IdeDapSessionSnapshot[] => sessionsCache;

/** 读取活跃会话快照（不订阅；无返回 null） */
export const readActiveDebugSession = (): IdeDapSessionSnapshot | null => activeSessionCache;

/** 读取选中会话 id（不订阅） */
export const readDebugSelectedSessionId = (): string | null => selectedSessionId;

/** 读取最近一次 ide_dap_state 事件（不订阅） */
export const readLastDapEvent = (): IdeDapStateEvent | null => lastDapEvent;

/** 读取最近一次调试结果（不订阅） */
export const readLastDebugResult = (): DebugResultSnapshot | null => lastDebugResult;

/** 读取指定线程的会话快照（不订阅；引用稳定） */
export function readDebugSessionsForThread(threadId: string): IdeDapSessionSnapshot[] {
	const cached = sessionsByThreadCache.get(threadId);
	if (cached) return cached;
	const filtered = sessionsCache.filter((session) => session.threadId === threadId);
	const value = filtered.length > 0 ? filtered : EMPTY_SESSIONS;
	sessionsByThreadCache.set(threadId, value);
	return value;
}

/** 读取指定线程的断点快照（不订阅；引用稳定） */
export function readDapBreakpointsForThread(threadId: string): DapBreakpointItem[] {
	const cached = breakpointsByThreadCache.get(threadId);
	if (cached) return cached;
	const value = breakpointsByThread.get(threadId) ?? EMPTY_BREAKPOINTS;
	breakpointsByThreadCache.set(threadId, value);
	return value;
}

/** 读取指定文件（绝对路径归一化）在所有线程中的断点（不订阅；引用稳定） */
export function readDapBreakpointsForFile(fileAbsPath: string): DapBreakpointItem[] {
	const key = normalizeDapFilePath(fileAbsPath);
	const cached = breakpointsByFileCache.get(key);
	if (cached) return cached;
	const matched: DapBreakpointItem[] = [];
	for (const items of breakpointsByThread.values()) {
		for (const item of items) {
			if (normalizeDapFilePath(item.file) === key) matched.push(item);
		}
	}
	const value = matched.length > 0 ? matched : EMPTY_BREAKPOINTS;
	breakpointsByFileCache.set(key, value);
	return value;
}

/** 订阅全部会话快照 */
export const useDebugSessions = (): IdeDapSessionSnapshot[] =>
	useSyncExternalStore(subscribeDebugState, readDebugSessions, () => EMPTY_SESSIONS);

/** 订阅活跃会话快照 */
export const useActiveDebugSession = (): IdeDapSessionSnapshot | null =>
	useSyncExternalStore(subscribeDebugState, readActiveDebugSession, () => null);

/** 订阅指定线程的会话快照（Dock 会话选择器） */
export const useDebugSessionsForThread = (threadId: string): IdeDapSessionSnapshot[] =>
	useSyncExternalStore(subscribeDebugState, () => readDebugSessionsForThread(threadId), () => EMPTY_SESSIONS);

/** 订阅选中会话 id（Dock 会话选择器） */
export const useDebugSelectedSessionId = (): string | null =>
	useSyncExternalStore(subscribeDebugState, readDebugSelectedSessionId, () => null);

/** 订阅最近一次调试结果（Dock 结果区） */
export const useLastDebugResult = (): DebugResultSnapshot | null =>
	useSyncExternalStore(subscribeDebugState, readLastDebugResult, () => null);

/** 订阅最近一次 ide_dap_state 事件（断点刷新等派生消费） */
export const useLastDapEvent = (): IdeDapStateEvent | null =>
	useSyncExternalStore(subscribeDebugState, readLastDapEvent, () => null);

/** 订阅指定线程的断点快照（Dock 断点列表） */
export const useDapBreakpointsForThread = (threadId: string): DapBreakpointItem[] =>
	useSyncExternalStore(subscribeDebugState, () => readDapBreakpointsForThread(threadId), () => EMPTY_BREAKPOINTS);

/** 订阅指定文件（绝对路径归一化）的断点快照（gutter 等） */
export const useDapBreakpointsForFile = (fileAbsPath: string): DapBreakpointItem[] =>
	useSyncExternalStore(subscribeDebugState, () => readDapBreakpointsForFile(fileAbsPath), () => EMPTY_BREAKPOINTS);
