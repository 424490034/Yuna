/**
 * searchSettings — 搜索设置的渲染层读写与 UI 辅助。
 *
 * 类型、默认值与归一逻辑来自共享模型（与主进程检索工具同口径）；
 * 本模块只负责本地缓存读写（已由主进程偏好存储承载）与设置面板辅助函数。
 */
import { flushLocalStore, readLocal, writeLocal } from './localStore';
import {
	DEFAULT_SEARCH_SETTINGS,
	SEARCH_SETTINGS_PREFERENCE_KEY,
	sanitizeSearchSettings,
	toMaxFileSizeBytes,
	type SearchSettings,
} from '../../../../../../../shared/ide/searchSettings';

export { DEFAULT_SEARCH_SETTINGS, toMaxFileSizeBytes, type SearchSettings };

/** 文件编码可选项（规范名，与 rg --encoding 接受值一致） */
export const SEARCH_ENCODING_OPTIONS: ReadonlyArray<{ value: string; labelKey: string }> = [
	{ value: 'utf8', labelKey: 'settings.search.encodingUtf8' },
	{ value: 'gbk', labelKey: 'settings.search.encodingGbk' },
	{ value: 'gb18030', labelKey: 'settings.search.encodingGb18030' },
	{ value: 'big5', labelKey: 'settings.search.encodingBig5' },
	{ value: 'shift-jis', labelKey: 'settings.search.encodingShiftJis' },
	{ value: 'euc-jp', labelKey: 'settings.search.encodingEucJp' },
	{ value: 'euc-kr', labelKey: 'settings.search.encodingEucKr' },
	{ value: 'utf-16le', labelKey: 'settings.search.encodingUtf16le' },
	{ value: 'utf-16be', labelKey: 'settings.search.encodingUtf16be' },
	{ value: 'windows-1252', labelKey: 'settings.search.encodingWindows1252' },
	{ value: 'iso-8859-1', labelKey: 'settings.search.encodingIso88591' },
	{ value: 'koi8-r', labelKey: 'settings.search.encodingKoi8r' },
];

/** 把多行文本解析为 glob 列表（逐行 trim、去空行与注释、去重） */
export function parseGlobList(raw: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const line of raw.split('\n')) {
		const trimmed = line.trim();
		// 空行与以 # 开头的注释行忽略
		if (!trimmed || trimmed.startsWith('#') || seen.has(trimmed)) {
			continue;
		}
		seen.add(trimmed);
		out.push(trimmed);
	}
	return out;
}

/** 把 glob 列表序列化回多行文本（供 textarea 回填） */
export function formatGlobList(list: readonly string[]): string {
	return list.join('\n');
}

/** 读取已持久化的搜索设置（未写入或非法时返回默认值） */
export function readSearchSettings(): SearchSettings {
	return sanitizeSearchSettings(readLocal<unknown>(SEARCH_SETTINGS_PREFERENCE_KEY, {}));
}

/** 持久化搜索设置（写入前先校验归一；搜索设置变更立即回写，保证 AI 检索即时生效） */
export function writeSearchSettings(settings: SearchSettings): void {
	writeLocal(SEARCH_SETTINGS_PREFERENCE_KEY, sanitizeSearchSettings(settings));
	void flushLocalStore();
}

/**
 * 文件类型预设（搜索 include 快捷选用）：主流后端语言源码扩展名 glob。
 * 语义镜像主进程 searchExcludeDefaults 的 BACKEND_SOURCE_INCLUDE_PRESETS
 * （渲染层不能直接 import 主进程模块，两处常量需同步维护）。
 */
export const SEARCH_INCLUDE_PRESETS: ReadonlyArray<{ label: string; value: string }> = [
	{ label: 'Py', value: '*.py' },
	{ label: 'Go', value: '*.go' },
	{ label: 'Java', value: '*.java' },
	{ label: 'Kotlin', value: '*.kt' },
	{ label: 'RS', value: '*.rs' },
	{ label: 'PHP', value: '*.php' },
	{ label: 'Ruby', value: '*.rb' },
	{ label: 'C', value: '*.c' },
	{ label: 'C++', value: '*.cpp' },
	{ label: 'C#', value: '*.cs' },
	{ label: 'Swift', value: '*.swift' },
	{ label: 'Scala', value: '*.scala' },
];

/**
 * toggle include 预设：输入串中已含该 glob 则移除，否则追加（空白/逗号分隔，去重保持顺序）。
 * 分隔语义与 useContentSearch 的 parseGlobs 一致。
 */
export function toggleIncludePreset(raw: string, glob: string): string {
	// 现有项解析（空白/逗号分隔，剔除空项）
	const items = raw.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
	// toggle：存在则移除，否则追加
	const next = items.includes(glob) ? items.filter((item) => item !== glob) : [...items, glob];
	// 去重保持首次出现顺序
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of next) {
		if (seen.has(item)) {
			continue;
		}
		seen.add(item);
		out.push(item);
	}
	return out.join(' ');
}
