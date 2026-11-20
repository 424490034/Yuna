/**
 * useBreadcrumbSettings — 面包屑配置 hook：读 localStore + 监听 storage 变更。
 */

import { useCallback, useEffect, useState } from 'react';
import {
	readBreadcrumbSettings,
	writeBreadcrumbSettings,
} from '../utils/breadcrumbSettings';
import type { BreadcrumbSettings } from '../utils/breadcrumbSettings';

/** hook 返回（当前配置 + 局部更新） */
export interface BreadcrumbSettingsState {
	/** 当前配置（已归一） */
	settings: BreadcrumbSettings;
	/** 局部更新并持久化 */
	patch: (patch: Partial<BreadcrumbSettings>) => void;
}

/**
 * 面包屑配置数据流：初始读 localStore、storage/自定义事件变化时重读、patch 防抖回写。
 */
export function useBreadcrumbSettings(): BreadcrumbSettingsState {
	// 惰性初值：首帧即拿到归一配置
	const [settings, setSettings] = useState<BreadcrumbSettings>(() => readBreadcrumbSettings());

	// 跨窗口/同窗口偏好广播时重读（preferenceChangeSync 派发 StorageEvent + STORAGE 自定义事件）
	useEffect(() => {
		const reread = () => {
			setSettings(readBreadcrumbSettings());
		};
		window.addEventListener('storage', reread);
		window.addEventListener('STORAGE', reread);
		return () => {
			window.removeEventListener('storage', reread);
			window.removeEventListener('STORAGE', reread);
		};
	}, []);

	// 局部更新并持久化（writeLocal 内部防抖回写主进程）
	const patch = useCallback((p: Partial<BreadcrumbSettings>) => {
		setSettings((prev) => {
			const next = { ...prev, ...p };
			writeBreadcrumbSettings(next);
			return next;
		});
	}, []);

	return { settings, patch };
}
