/**
 * copyPathSeparator — 复制路径分隔符换算（explorer.copyPathSeparator / copyRelativePathSeparator）。
 * auto 跟随宿主平台（Windows 反斜杠），'/' 与 '\\' 为强制取值。
 */

/** 复制路径分隔符取值 */
export type CopyPathSeparatorMode = 'auto' | '/' | '\\';

/** 宿主平台是否为 Windows（渲染进程按 UA/platform 判定；无法判定时按 Windows 处理） */
export function isWindowsHost(): boolean {
	if (typeof navigator === 'undefined') {
		return true;
	}
	const ua = navigator.userAgent ?? '';
	const platform = navigator.platform ?? '';
	return /Windows/i.test(ua) || /Win/i.test(platform);
}

/**
 * 解析生效分隔符（auto 跟随平台）。
 * @param mode 设置取值
 */
export function resolveCopyPathSeparator(mode: CopyPathSeparatorMode): '/' | '\\' {
	if (mode === '/' || mode === '\\') {
		return mode;
	}
	return isWindowsHost() ? '\\' : '/';
}

/**
 * 按设置把路径中的正反斜杠统一替换为目标分隔符。
 * UNC 路径（`\\server\share` / `//server/share`）换算为反斜杠时保留前导双斜杠。
 * @param path 原始路径（可混合正反斜杠）
 * @param mode 设置取值
 */
export function applyCopyPathSeparator(path: string, mode: CopyPathSeparatorMode): string {
	const separator = resolveCopyPathSeparator(mode);
	const isUnc = path.startsWith('\\\\') || path.startsWith('//');
	// info UNC 前缀在反斜杠模式下必须保留双斜杠，不能被斜杠收敛压成单斜杠
	if (isUnc && separator === '\\') {
		/** UNC 前缀之后的路径段（去掉前导双斜杠后归一） */
		const body = path.slice(2).replace(/[\\/]+/g, '\\');
		return `\\\\${body}`;
	}
	return path.replace(/[\\/]+/g, separator);
}
