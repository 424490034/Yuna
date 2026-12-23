/**
 * breadcrumbSettings — 面包屑配置归一与读写纯逻辑（单键 JSON 持久化）。
 *
 * 配置项：filePath/symbolPath 三态（on/off/last，默认 on）、icons 布尔（默认 true）。
 * 独立持久化键，不进入 EditorSettings（避免与并行分支的编辑器设置迁移相互踩踏）。
 */

import { readLocal, writeLocal } from './localStore';

/** 面包屑显示模式（官方 on/off/last） */
export type BreadcrumbDisplayMode = 'on' | 'off' | 'last';

/** 面包屑配置（官方默认值） */
export interface BreadcrumbSettings {
	/** 文件路径显示模式 */
	filePath: BreadcrumbDisplayMode;
	/** 符号链显示模式 */
	symbolPath: BreadcrumbDisplayMode;
	/** 是否渲染图标 */
	icons: boolean;
}

/** 官方默认配置 */
export const DEFAULT_BREADCRUMB_SETTINGS: BreadcrumbSettings = {
	filePath: 'on',
	symbolPath: 'on',
	icons: true,
};

/** 持久化键（localStore 主进程偏好存储） */
export const BREADCRUMB_SETTINGS_KEY = 'yuna:breadcrumbs-settings-v1';

/**
 * 配置归一：非法模式回落 on、非法布尔回落 true（脏数据防御）。
 */
export function normalizeBreadcrumbSettings(raw: unknown): BreadcrumbSettings {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { ...DEFAULT_BREADCRUMB_SETTINGS };
	}
	const record = raw as Record<string, unknown>;
	// 模式合法集合（官方 enum）
	const isMode = (v: unknown): v is BreadcrumbDisplayMode => v === 'on' || v === 'off' || v === 'last';
	return {
		filePath: isMode(record.filePath) ? record.filePath : DEFAULT_BREADCRUMB_SETTINGS.filePath,
		symbolPath: isMode(record.symbolPath) ? record.symbolPath : DEFAULT_BREADCRUMB_SETTINGS.symbolPath,
		icons: typeof record.icons === 'boolean' ? record.icons : DEFAULT_BREADCRUMB_SETTINGS.icons,
	};
}

/** 读取面包屑配置（localStore 未就绪/损坏回落官方默认） */
export function readBreadcrumbSettings(): BreadcrumbSettings {
	return normalizeBreadcrumbSettings(readLocal(BREADCRUMB_SETTINGS_KEY));
}

/** 写入面包屑配置（localStore 防抖回写主进程） */
export function writeBreadcrumbSettings(settings: BreadcrumbSettings): void {
	writeLocal(BREADCRUMB_SETTINGS_KEY, settings);
}
