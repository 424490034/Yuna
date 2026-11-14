/**
 * lspWatchIgnore — 文件监听的内建忽略目录。
 *
 * 依赖、版本库与构建产物目录会在安装或构建时产生大量事件，默认不向任何
 * 语言服务器投递；即使服务器显式声明这些路径，也不会绕过忽略规则。
 */

/** 内建忽略目录（不区分大小写） */
export const DEFAULT_WATCH_IGNORED_DIRS: readonly string[] = ['node_modules', '.git', '.yuna', 'dist'];

/** 判断路径是否落在忽略目录内 */
export function isIgnoredWatchPath(
	filePath: string,
	ignored: readonly string[] = DEFAULT_WATCH_IGNORED_DIRS
): boolean {
	const segments = filePath.replace(/\\/g, '/').toLowerCase().split('/');
	const names = new Set(ignored.map((name) => name.toLowerCase()));
	return segments.some((segment) => names.has(segment));
}
