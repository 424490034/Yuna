/**
 * pathUtils — 资源管理器路径字符串工具（纯函数）：
 * 统一反斜杠归一、末段名、目录、扩展名与父目录计算，避免各模块重复实现导致判定漂移。
 */

/** 反斜杠归一为正斜杠（保留首尾分隔符结构） */
export function normalizeRel(path: string): string {
	return path.replace(/\\/g, '/');
}

/** 路径末段名（忽略空段；全空输入返回原串） */
export function baseNameOf(path: string): string {
	const segments = normalizeRel(path).split('/').filter(Boolean);
	return segments[segments.length - 1] ?? path;
}

/** 路径所在目录（归一后去掉末段；无上级目录返回空串） */
export function dirNameOf(path: string): string {
	const segments = normalizeRel(path).split('/').filter(Boolean);
	segments.pop();
	return segments.join('/');
}

/** 扩展名（含点；无扩展名与 dotfile 返回空串） */
export function extNameOf(path: string): string {
	const leaf = baseNameOf(path);
	const dot = leaf.lastIndexOf('.');
	return dot > 0 ? leaf.slice(dot) : '';
}

/** 相对路径的父目录（根级条目与空串返回空串） */
export function parentRelOf(rel: string): string {
	return rel ? dirNameOf(rel) : '';
}
