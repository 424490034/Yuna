import { readLocal, writeLocal } from './localStore';

/** 默认启动窗口偏好：system=跟随上次关闭，agent/editor=固定对应窗口 */
export type StartupWindowPreference = 'system' | 'agent' | 'editor';

/** 默认启动窗口偏好（跟随上次关闭） */
export const DEFAULT_STARTUP_WINDOW_PREFERENCE: StartupWindowPreference = 'system';

/** 默认启动窗口偏好 localStorage 键（设置变更同步写，首帧 useState 同步读防闪切） */
export const STARTUP_WINDOW_PREFERENCE_LS_KEY = 'yuna:startup-window-pref-v1';

/** 归一化偏好值：非法/缺失回落默认（system） */
export function normalizeStartupWindowPreference(value: unknown): StartupWindowPreference {
	return value === 'agent' || value === 'editor' ? value : DEFAULT_STARTUP_WINDOW_PREFERENCE;
}

/** 读取本地缓存的启动窗口偏好（无值回落默认） */
export function readStartupWindowPreference(storageKey: string = STARTUP_WINDOW_PREFERENCE_LS_KEY): StartupWindowPreference {
	try {
		if (typeof window !== 'undefined') {
			return normalizeStartupWindowPreference(readLocal(storageKey));
		}
	} catch {
		/* ignore */
	}
	return DEFAULT_STARTUP_WINDOW_PREFERENCE;
}

/** 写入本地缓存的启动窗口偏好（与 electron-store 双写，首帧防闪切用） */
export function writeStartupWindowPreference(
	value: StartupWindowPreference,
	storageKey: string = STARTUP_WINDOW_PREFERENCE_LS_KEY,
): void {
	try {
		writeLocal(storageKey, value);
	} catch {
		/* ignore */
	}
}

/** 会话自动滚动缺省值（默认开启） */
export const DEFAULT_CHAT_AUTO_SCROLL_ENABLED = true;

/** 会话自动滚动 localStorage 键（设置变更同步写，首帧 useState 同步读防闪切） */
export const CHAT_AUTO_SCROLL_LS_KEY = 'yuna:chat-auto-scroll-v1';

/** 会话自动滚动变更事件：同窗口内设置页写入后通知嵌入式面板同步 */
export const CHAT_AUTO_SCROLL_CHANGED_EVENT = 'yuna:chat-auto-scroll-changed';

/** 归一化会话自动滚动开关：仅显式 false 视为关闭，其余回落默认开启 */
export function normalizeChatAutoScrollEnabled(value: unknown): boolean {
	return value === false ? false : DEFAULT_CHAT_AUTO_SCROLL_ENABLED;
}

/** 读取本地缓存的会话自动滚动开关（无值回落默认开启） */
export function readChatAutoScrollEnabled(storageKey: string = CHAT_AUTO_SCROLL_LS_KEY): boolean {
	try {
		if (typeof window !== 'undefined') {
			const raw = readLocal<unknown>(storageKey);
			if (raw === false || raw === 'false') {
				return false;
			}
			if (raw === true || raw === 'true') {
				return true;
			}
		}
	} catch {
		/* ignore */
	}
	return DEFAULT_CHAT_AUTO_SCROLL_ENABLED;
}

/** 写入本地缓存的会话自动滚动开关（与 electron-store 双写，首帧防闪切用） */
export function writeChatAutoScrollEnabled(
	value: boolean,
	storageKey: string = CHAT_AUTO_SCROLL_LS_KEY,
): void {
	try {
		writeLocal(storageKey, String(value));
	} catch {
		/* ignore */
	}
	// info 同窗口内 storage 事件不会触发，用自定义事件通知嵌入式面板立即同步
	if (typeof window !== 'undefined') {
		window.dispatchEvent(new Event(CHAT_AUTO_SCROLL_CHANGED_EVENT));
	}
}

/** 逐条工具步摘要缺省值（默认开启，与既有「最近一步」行为一致） */
export const DEFAULT_STEP_SUMMARIES_ENABLED = true;

/** 逐条工具步摘要存储键（对应显示项 display.stepSummaries） */
export const STEP_SUMMARIES_LS_KEY = 'yuna:display-step-summaries-v1';

/** 逐条工具步摘要变更事件：设置页写入后通知各面板立即同步 */
export const STEP_SUMMARIES_CHANGED_EVENT = 'yuna:step-summaries-changed';

/** 归一化逐条工具步摘要开关：仅显式 false 视为关闭，其余回落默认开启 */
export function normalizeStepSummariesEnabled(value: unknown): boolean {
	return value === false ? false : DEFAULT_STEP_SUMMARIES_ENABLED;
}

/** 读取本地缓存的逐条工具步摘要开关（无值回落默认开启） */
export function readStepSummariesEnabled(storageKey: string = STEP_SUMMARIES_LS_KEY): boolean {
	try {
		if (typeof window !== 'undefined') {
			const raw = readLocal<unknown>(storageKey);
			if (raw === false || raw === 'false') {
				return false;
			}
			if (raw === true || raw === 'true') {
				return true;
			}
		}
	} catch {
		/* ignore */
	}
	return DEFAULT_STEP_SUMMARIES_ENABLED;
}

/** 写入本地缓存的逐条工具步摘要开关（与 electron-store 双写，首帧防闪切用） */
export function writeStepSummariesEnabled(
	value: boolean,
	storageKey: string = STEP_SUMMARIES_LS_KEY,
): void {
	try {
		writeLocal(storageKey, String(value));
	} catch {
		/* ignore */
	}
	// info 同窗口内 storage 事件不会触发，用自定义事件通知各面板立即同步
	if (typeof window !== 'undefined') {
		window.dispatchEvent(new Event(STEP_SUMMARIES_CHANGED_EVENT));
	}
}
