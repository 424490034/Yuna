/**
 * searchExcludeDefaults — 搜索默认排除规则与搜索设置默认值。
 *
 * 两套默认排除分开管理（与主流编辑器一致）：
 * - search.exclude：仅作用于搜索（依赖目录 + 搜索中间产物）
 * - files.exclude：仅作用于文件树（版本库元数据 + 系统垃圾文件）
 * 搜索时两者叠加，用户可各自增删。
 */

/** 搜索默认排除（依赖目录体量大且几乎不含业务代码） */
export const DEFAULT_SEARCH_EXCLUDE: readonly string[] = ['**/node_modules', '**/bower_components', '**/*.code-search'];

/** 文件树默认排除（版本库元数据与系统垃圾文件） */
export const DEFAULT_FILES_EXCLUDE: readonly string[] = [
	'**/.git',
	'**/.svn',
	'**/.hg',
	'**/.DS_Store',
	'**/Thumbs.db',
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
