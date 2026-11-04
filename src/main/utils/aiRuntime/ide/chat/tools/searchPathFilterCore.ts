/**
 * searchPathFilterCore — 路径列表按用户排除 glob 过滤（纯函数，供 glob 枚举复用）。
 */
import { expandUserGlob } from '../../../../nodeServer/server/ideAsync/searchRgGlob';
import { matchGlobPattern } from '../workspaceToolsCore';

/** 把单条排除 glob 展开为可直接匹配文件路径的模式（目录模式补 `/**` 覆盖子项） */
function expandExcludePattern(pattern: string): string[] {
	const expanded = expandUserGlob(pattern);
	const out: string[] = [];
	const pushPattern = (item: string): void => {
		if (!item) {
			return;
		}
		out.push(item);
		if (!item.endsWith('/**')) {
			out.push(`${item}/**`);
		}
	};
	for (const item of expanded) {
		if (!item) {
			continue;
		}
		pushPattern(item);
		// info minimatch 的 `**/x` 不匹配根级 x：补去前导 `**/` 的根级变体
		if (item.startsWith('**/')) {
			pushPattern(item.slice(3));
		}
	}
	return out;
}

/**
 * 过滤掉命中排除 glob 的路径。
 * @param paths 待过滤路径（工作区相对或参考根绝对路径，正斜杠）
 * @param excludePatterns 用户排除 glob（不传表示不过滤）
 * @param caseInsensitive Windows 路径匹配忽略大小写
 */
export function filterPathsByExcludePatterns(
	paths: readonly string[],
	excludePatterns: readonly string[] | undefined,
	caseInsensitive: boolean,
): string[] {
	if (!excludePatterns || excludePatterns.length === 0) {
		return [...paths];
	}
	const patterns: string[] = [];
	const seen = new Set<string>();
	for (const raw of excludePatterns) {
		for (const pattern of expandExcludePattern(raw)) {
			if (seen.has(pattern)) {
				continue;
			}
			seen.add(pattern);
			patterns.push(pattern);
		}
	}
	if (patterns.length === 0) {
		return [...paths];
	}
	return paths.filter(
		(pathValue) =>
			!patterns.some((pattern) =>
				matchGlobPattern(pathValue.replace(/\\/g, '/'), pattern, { caseInsensitive }),
			),
	);
}
