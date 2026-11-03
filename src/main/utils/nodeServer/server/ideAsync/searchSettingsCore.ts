/**
 * searchSettingsCore — 主进程侧搜索设置读取与检索约束求值。
 *
 * 渲染层设置面板写入通用偏好键；grep / find / searchInFilesRg / glob / contentSearch
 * 统一经本模块取生效设置，避免各工具各自硬编码排除规则而与用户配置脱节。
 */
import {
	SEARCH_SETTINGS_PREFERENCE_KEY,
	sanitizeSearchSettings,
	toMaxFileSizeBytes,
	type SearchSettings,
} from '../../../../../shared/ide/searchSettings';
import { readPreference } from './preferencesStoreCore';
import {
	ALWAYS_ON_EXCLUDES,
	DEFAULT_FILES_EXCLUDE,
	DEFAULT_SEARCH_EXCLUDE,
	mergeExcludePatterns,
} from './searchExcludeDefaults';

/** 读取用户搜索设置（缺失或非法时回落默认值） */
export function readSearchSettingsFromPreferences(): SearchSettings {
	return sanitizeSearchSettings(readPreference(SEARCH_SETTINGS_PREFERENCE_KEY));
}

/**
 * 求生效排除项：
 * - respectExcludeSettings 开启：面板排除 + search.exclude + files.exclude + 各自默认排除；
 * - 关闭：仅保留永远生效的兜底排除（依赖目录/版本库元数据不随开关涌入结果）。
 */
export function buildEffectiveExcludePatterns(
	settings: SearchSettings,
	panelExclude?: readonly string[],
): string[] {
	if (settings.respectExcludeSettings !== true) {
		return mergeExcludePatterns(ALWAYS_ON_EXCLUDES);
	}
	return mergeExcludePatterns(
		panelExclude,
		settings.searchExclude,
		DEFAULT_SEARCH_EXCLUDE,
		settings.filesExclude,
		DEFAULT_FILES_EXCLUDE,
	);
}

/** 求忽略文件层是否生效（设置页主开关与面板快捷开关取交集） */
export function resolveRespectGitIgnore(settings: SearchSettings): boolean {
	return settings.useIgnoreFiles && settings.respectGitIgnore;
}

/**
 * 求单文件大小上限：
 * - 用户设置 0（不限）→ 保留调用方安全上限；
 * - 用户设置上限小于调用方安全上限 → 采用用户更严格值；
 * - 否则维持调用方安全上限。
 */
export function resolveMaxFileSizeBytes(
	settings: SearchSettings,
	hardCapBytes: number,
): number {
	const userBytes = toMaxFileSizeBytes(settings.maxFileSizeMb);
	return userBytes === undefined ? hardCapBytes : Math.min(userBytes, hardCapBytes);
}
