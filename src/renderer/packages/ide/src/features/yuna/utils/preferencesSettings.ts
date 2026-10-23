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
