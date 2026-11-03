/**
 * searchExcludeDefaults — 搜索默认排除规则与搜索设置默认值。
 *
 * 两套默认排除分开管理（与主流编辑器一致）：
 * - search.exclude：仅作用于搜索（依赖目录 + 搜索中间产物）
 * - files.exclude：仅作用于文件树（版本库元数据 + 系统垃圾文件）
 * 搜索时两者叠加，用户可各自增删。
 */

/**
 * 搜索默认排除（依赖目录与构建产物：体量大且几乎不含手写业务代码）。
 *
 * 多语言兼容原则：只排除「由工具链生成、不会被检索价值」的目录，
 * 不排除可能承载手写源码的目录（如 src / lib / app / build 脚本目录）。
 * - JS/TS：node_modules、bower_components
 * - Rust / Maven：target
 * - Java / Gradle：.gradle、.mvn
 * - Python：__pycache__、.venv、venv、.tox、.pytest_cache、.mypy_cache、*.egg-info
 * - 仓库级：.worktree（同一仓库的多份检出，命中会重复）
 */
export const DEFAULT_SEARCH_EXCLUDE: readonly string[] = [
	'**/node_modules',
	'**/bower_components',
	'**/*.code-search',
	'**/.worktree',
	'**/target',
	'**/.gradle',
	'**/.mvn',
	'**/__pycache__',
	'**/.venv',
	'**/venv',
	'**/.tox',
	'**/.pytest_cache',
	'**/.mypy_cache',
	'**/*.egg-info',
];

/** 文件树默认排除（版本库元数据与系统垃圾文件） */
export const DEFAULT_FILES_EXCLUDE: readonly string[] = [
	'**/.git',
	'**/.svn',
	'**/.hg',
	'**/.DS_Store',
	'**/Thumbs.db',
];

/**
 * 永远生效的兜底排除（设计决策）：搜索排除设置开关关闭时，仅解除用户可配置的
 * 排除来源（面板 exclude / search.exclude / files.exclude），本集合无条件叠加，
 * 保证依赖目录与版本库元数据不会随开关关闭而涌入结果（与主流编辑器语义一致）。
 */
export const ALWAYS_ON_EXCLUDES: readonly string[] = [...DEFAULT_SEARCH_EXCLUDE, ...DEFAULT_FILES_EXCLUDE];

/**
 * 后端语言文件类型预设：主流后端语言的源码扩展名 glob 集合，
 * 仅供设置页 / UI 作为「文件类型预设」展示与快捷选用；
 * 搜索主链路不传 include 时引擎天然覆盖全部文本文件，无需按语言白名单过滤。
 * 语义镜像渲染层 searchSettings 的 SEARCH_INCLUDE_PRESETS（两处常量需同步维护）。
 */
export const BACKEND_SOURCE_INCLUDE_PRESETS: readonly string[] = [
	'**/*.py',
	'**/*.go',
	'**/*.java',
	'**/*.kt',
	'**/*.rs',
	'**/*.php',
	'**/*.rb',
	'**/*.c',
	'**/*.h',
	'**/*.cpp',
	'**/*.hpp',
	'**/*.cs',
	'**/*.swift',
	'**/*.scala',
];

/** 单次搜索默认结果上限（取值足够大，避免过早截断导致「搜不全」观感） */
export const DEFAULT_MAX_SEARCH_RESULTS = 20000;

/**
 * 合并排除项：各来源依次追加并去重（保持来源优先级顺序）。
 * 空串与纯空白项忽略；`!` 前缀由调用方在 glob 展开层处理。
 */
export function mergeExcludePatterns(...sources: Array<readonly string[] | undefined>): string[] {
	const out: string[] = [];
	const seen = new Set<string>();
	for (const source of sources) {
		for (const pattern of source ?? []) {
			const trimmed = pattern.trim();
			if (trimmed && !seen.has(trimmed)) {
				seen.add(trimmed);
				out.push(trimmed);
			}
		}
	}
	return out;
}
