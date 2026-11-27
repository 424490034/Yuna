/**
 * lspWatchIgnore — 文件监听的内建忽略目录。
 *
 * 依赖、版本库与构建产物目录会在安装或构建时产生大量事件，默认不向任何
 * 语言服务器投递；即使服务器显式声明这些路径，也不会绕过忽略规则。
 * 监听基准目录本身位于忽略目录内时仍正常工作，只有基准目录之下的路径受
 * 忽略规则约束。
 */

/** 内建忽略目录（不区分大小写） */
export const DEFAULT_WATCH_IGNORED_DIRS: readonly string[] = ['node_modules', '.git', '.yuna', 'dist'];

/** 任何配置下都不监听的目录名（依赖目录与版本库元数据） */
const NEVER_WATCHED_DIR_NAMES: ReadonlySet<string> = new Set(['node_modules', '.git']);

/** 规范化忽略名称集合 */
function ignoredNameSet(ignored: readonly string[]): Set<string> {
	return new Set(ignored.map((name) => name.toLowerCase()));
}

/** 判断相对路径是否落在永不监听的目录段（依赖目录、VCS 对象库） */
function isNeverWatchedRelative(segments: readonly string[]): boolean {
	for (let index = 0; index < segments.length; index += 1) {
		const segment = segments[index];
		if (segment === 'node_modules') {
			return true;
		}
		const next = segments[index + 1];
		if (segment === '.git' && (next === 'objects' || next === 'subtree-cache')) {
			return true;
		}
		if (segment === '.hg' && next === 'store') {
			return true;
		}
	}
	return false;
}

/** 判断相对基准目录的路径是否落在忽略目录内 */
export function isIgnoredWatchRelativePath(
	relativePath: string,
	ignored: readonly string[] = DEFAULT_WATCH_IGNORED_DIRS
): boolean {
	const names = ignoredNameSet(ignored);
	const segments = relativePath.replace(/\\/g, '/').toLowerCase().split('/');
	return isNeverWatchedRelative(segments) || segments.some((segment) => names.has(segment));
}

/** 判断路径是否落在忽略目录内 */
export function isIgnoredWatchPath(
	filePath: string,
	ignored: readonly string[] = DEFAULT_WATCH_IGNORED_DIRS
): boolean {
	return isIgnoredWatchRelativePath(filePath, ignored);
}

/** 判断目录名是否应在按目录降级监听时跳过 */
export function isIgnoredWatchDirName(
	name: string,
	ignored: readonly string[] = DEFAULT_WATCH_IGNORED_DIRS
): boolean {
	const normalized = name.toLowerCase();
	return NEVER_WATCHED_DIR_NAMES.has(normalized) || ignoredNameSet(ignored).has(normalized);
}
