/**
 * 搜索设置共享模型：渲染层设置面板与主进程检索工具共用同一份类型、默认值与归一逻辑。
 */

/** 搜索设置持久化键（主进程偏好存储与渲染层本地缓存共用） */
export const SEARCH_SETTINGS_PREFERENCE_KEY = 'yuna.search.settings';

/** 文件编码可选项（规范名，与 rg --encoding 接受值一致） */
export const SEARCH_ENCODING_VALUES: readonly string[] = [
	'utf8',
	'gbk',
	'gb18030',
	'big5',
	'shift-jis',
	'euc-jp',
	'euc-kr',
	'utf-16le',
	'utf-16be',
	'windows-1252',
	'iso-8859-1',
	'koi8-r',
];

/** 合法编码值集合（用于校验持久化值） */
const ENCODING_VALUE_SET = new Set(SEARCH_ENCODING_VALUES);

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
	/** search.showLineNumbers：结果列表显示行号列 */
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
	/** 搜索面板快捷开关：区分大小写 */
	matchCase: boolean;
	/** 搜索面板快捷开关：全词匹配 */
	wholeWord: boolean;
	/** 搜索面板快捷开关：正则模式 */
	isRegex: boolean;
	/** 搜索面板快捷开关：遵循忽略文件（与 useIgnoreFiles 主开关取交集） */
	respectGitIgnore: boolean;
	/** AI 检索是否继承 IDE 搜索配置（关闭时使用 oh-my-pi 默认检索范围） */
	aiUseIdeSearchSettings: boolean;
}

/** 默认设置 */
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
	matchCase: false,
	wholeWord: false,
	isRegex: false,
	respectGitIgnore: true,
	aiUseIdeSearchSettings: false,
};

/** maxFileSize 合法区间（MB）：0 = 不限制，上限 4096 防止误填拖垮扫描 */
const MAX_FILE_SIZE_MB_LIMIT = 4096;

/**
 * 归一结果上限：区分三态。
 * - 字段缺失（undefined）→ 回落默认 20000
 * - 显式 null / 0 / 负数 → null（不限量）
 * - 正数 → 向下取整
 */
function resolveMaxResults(value: unknown): number | null {
	if (value === null) {
		return null;
	}
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return DEFAULT_SEARCH_SETTINGS.maxResults;
	}
	return value > 0 ? Math.floor(value) : null;
}

/** 逐字段校验并回退默认（防止手改存储或旧版本残留字段导致非法值） */
export function sanitizeSearchSettings(raw: unknown): SearchSettings {
	const source =
		raw && typeof raw === 'object' && !Array.isArray(raw)
			? (raw as Partial<SearchSettings>)
			: {};
	const num = (value: unknown, fallback: number): number =>
		typeof value === 'number' && Number.isFinite(value) ? value : fallback;
	const bool = (value: unknown, fallback: boolean): boolean =>
		typeof value === 'boolean' ? value : fallback;
	const list = (value: unknown): string[] =>
		Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
	const useIgnoreFiles = bool(source.useIgnoreFiles, DEFAULT_SEARCH_SETTINGS.useIgnoreFiles);
	const maxFileSizeMb = Math.min(
		MAX_FILE_SIZE_MB_LIMIT,
		Math.max(0, num(source.maxFileSizeMb, DEFAULT_SEARCH_SETTINGS.maxFileSizeMb)),
	);
	return {
		searchExclude: list(source.searchExclude),
		filesExclude: list(source.filesExclude),
		maxResults: resolveMaxResults(source.maxResults),
		maxFileSizeMb,
		followSymlinks: bool(source.followSymlinks, DEFAULT_SEARCH_SETTINGS.followSymlinks),
		smartCase: bool(source.smartCase, DEFAULT_SEARCH_SETTINGS.smartCase),
		showLineNumbers: bool(source.showLineNumbers, DEFAULT_SEARCH_SETTINGS.showLineNumbers),
		useIgnoreFiles,
		respectExcludeSettings: bool(
			source.respectExcludeSettings,
			DEFAULT_SEARCH_SETTINGS.respectExcludeSettings,
		),
		// info 全局/父目录忽略依赖主开关：主开关关闭时两者强制关闭
		useGlobalIgnoreFiles:
			bool(source.useGlobalIgnoreFiles, DEFAULT_SEARCH_SETTINGS.useGlobalIgnoreFiles) &&
			useIgnoreFiles,
		useParentIgnoreFiles:
			bool(source.useParentIgnoreFiles, DEFAULT_SEARCH_SETTINGS.useParentIgnoreFiles) &&
			useIgnoreFiles,
		encoding: ENCODING_VALUE_SET.has(String(source.encoding))
			? String(source.encoding)
			: DEFAULT_SEARCH_SETTINGS.encoding,
		matchCase: bool(source.matchCase, DEFAULT_SEARCH_SETTINGS.matchCase),
		wholeWord: bool(source.wholeWord, DEFAULT_SEARCH_SETTINGS.wholeWord),
		isRegex: bool(source.isRegex, DEFAULT_SEARCH_SETTINGS.isRegex),
		respectGitIgnore: bool(source.respectGitIgnore, DEFAULT_SEARCH_SETTINGS.respectGitIgnore),
		aiUseIdeSearchSettings: bool(
			source.aiUseIdeSearchSettings,
			DEFAULT_SEARCH_SETTINGS.aiUseIdeSearchSettings,
		),
	};
}

/** 单文件大小上限换算为字节（0 = 不限制，返回 undefined 以省略 rg 参数） */
export function toMaxFileSizeBytes(maxFileSizeMb: number): number | undefined {
	if (!Number.isFinite(maxFileSizeMb) || maxFileSizeMb <= 0) {
		return undefined;
	}
	return Math.floor(maxFileSizeMb * 1024 * 1024);
}
