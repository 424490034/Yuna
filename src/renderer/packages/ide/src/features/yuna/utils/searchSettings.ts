/**
 * searchSettings — 搜索设置持久化与求值（渲染层）。
 *
 * 设置项与主流编辑器同名同默认值：
 * - search.exclude / files.exclude：glob 列表（每行一条）
 * - search.maxResults：null = 不限量
 * - search.maxFileSize / search.followSymlinks / search.smartCase / search.showLineNumbers
 * - search.useIgnoreFiles / useGlobalIgnoreFiles / useParentIgnoreFiles
 * - files.encoding：搜索与文件读写共用的默认编码（非 utf8 时透传 rg --encoding）
 *
 * 配置存本地存储（不随工作区切换丢失）；读取时逐字段校验，非法值回退默认。
 */
import { readLocal, writeLocal } from './localStore';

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

/** 合法编码值集合（用于校验持久化值） */
const ENCODING_VALUES = new Set(SEARCH_ENCODING_OPTIONS.map((o) => o.value));

/** 搜索设置 */
export interface SearchSettings {
	/** search.exclude：搜索专用排除 glob */
	searchExclude: string[];
	/** files.exclude：文件树排除 glob（搜索时同样生效） */
	filesExclude: string[];
	/** search.maxResults：null = 不限量 */
	maxResults: number | null;
	/** search.maxFileSize：单文件大小上限（MB）；0 = 不限制 */
	maxFileSizeMb: number;
	/** search.followSymlinks：跟随符号链接目录 */
	followSymlinks: boolean;
	/** search.smartCase：全小写查询忽略大小写，含大写时区分大小写 */
	smartCase: boolean;
	/** search.showLineNumbers：结果列表显示行号列（多行匹配的 +N 标记始终显示） */
	showLineNumbers: boolean;
	/** search.useIgnoreFiles：使用 .gitignore/.ignore */
	useIgnoreFiles: boolean;
	/** search.respectExcludeSettings：使用排除设置（search.exclude / files.exclude 叠加；与忽略文件层独立） */
	respectExcludeSettings: boolean;
	/** search.useGlobalIgnoreFiles：使用 git 全局忽略文件（依赖 useIgnoreFiles） */
	useGlobalIgnoreFiles: boolean;
	/** search.useParentIgnoreFiles：使用父目录忽略文件（依赖 useIgnoreFiles） */
	useParentIgnoreFiles: boolean;
	/** files.encoding：默认字符集编码 */
	encoding: string;
}

/** 持久化键 */
const STORAGE_KEY = 'yuna.search.settings';

/** 默认设置（与主流编辑器默认值一致） */
export const DEFAULT_SEARCH_SETTINGS: SearchSettings = {
	searchExclude: [],
	filesExclude: [],
	maxResults: 20000,
	maxFileSizeMb: 20,
	followSymlinks: true,
	smartCase: true,
	showLineNumbers: true,
	useIgnoreFiles: true,
	respectExcludeSettings: true,
	useGlobalIgnoreFiles: false,
	useParentIgnoreFiles: false,
	encoding: 'utf8',
};

/** maxFileSize 合法区间（MB）：0 = 不限制，上限 4096 防止误填拖垮扫描 */
const MAX_FILE_SIZE_MB_LIMIT = 4096;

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

/**
 * 归一结果上限：区分三态。
 * - 字段缺失（undefined）→ 回落默认 20000
 * - 显式 null / 0 / 负数 → null（不限量）
 * - 正数 → 向下取整
 */
function resolveMaxResults(value: unknown): number | null {
	// info 显式 null 表示用户主动选了「不限量」
	if (value === null) {
		return null;
	}
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return DEFAULT_SEARCH_SETTINGS.maxResults;
	}
	return value > 0 ? Math.floor(value) : null;
}

/** 逐字段校验并回退默认（防止手改存储或旧版本残留字段导致非法值） */
function sanitize(raw: Partial<SearchSettings> | undefined): SearchSettings {
	const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
	const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
	const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
	const maxFileSizeMb = Math.min(MAX_FILE_SIZE_MB_LIMIT, Math.max(0, num(raw?.maxFileSizeMb, DEFAULT_SEARCH_SETTINGS.maxFileSizeMb)));
	return {
		searchExclude: list(raw?.searchExclude),
		filesExclude: list(raw?.filesExclude),
		// info 区分「未设置」与「显式不限量」：只有显式 0 / null 才表示不限量，
		// 字段缺失（首次运行、旧版本存储）必须回落到默认值而非 null
		maxResults: resolveMaxResults(raw?.maxResults),
		maxFileSizeMb,
		followSymlinks: bool(raw?.followSymlinks, DEFAULT_SEARCH_SETTINGS.followSymlinks),
		smartCase: bool(raw?.smartCase, DEFAULT_SEARCH_SETTINGS.smartCase),
		showLineNumbers: bool(raw?.showLineNumbers, DEFAULT_SEARCH_SETTINGS.showLineNumbers),
		useIgnoreFiles: bool(raw?.useIgnoreFiles, DEFAULT_SEARCH_SETTINGS.useIgnoreFiles),
		respectExcludeSettings: bool(raw?.respectExcludeSettings, DEFAULT_SEARCH_SETTINGS.respectExcludeSettings),
		// info 全局/父目录忽略依赖主开关：主开关关闭时两者强制关闭
		useGlobalIgnoreFiles: bool(raw?.useGlobalIgnoreFiles, DEFAULT_SEARCH_SETTINGS.useGlobalIgnoreFiles) && bool(raw?.useIgnoreFiles, true),
		useParentIgnoreFiles: bool(raw?.useParentIgnoreFiles, DEFAULT_SEARCH_SETTINGS.useParentIgnoreFiles) && bool(raw?.useIgnoreFiles, true),
		encoding: ENCODING_VALUES.has(String(raw?.encoding)) ? String(raw?.encoding) : DEFAULT_SEARCH_SETTINGS.encoding,
	};
}

/** 读取已持久化的搜索设置（未写入或非法时返回默认值） */
export function readSearchSettings(): SearchSettings {
	return sanitize(readLocal<Partial<SearchSettings>>(STORAGE_KEY, {}) as Partial<SearchSettings>);
}

/** 持久化搜索设置（写入前先校验归一） */
export function writeSearchSettings(settings: SearchSettings): void {
	writeLocal(STORAGE_KEY, sanitize(settings));
}

/** 单文件大小上限换算为字节（0 = 不限制，返回 undefined 以省略 rg 参数） */
export function toMaxFileSizeBytes(maxFileSizeMb: number): number | undefined {
	if (!Number.isFinite(maxFileSizeMb) || maxFileSizeMb <= 0) {
		return undefined;
	}
	return Math.floor(maxFileSizeMb * 1024 * 1024);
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
