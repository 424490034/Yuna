/**
 * extVsixDrop — 扩展面板「拖入 .vsix 安装」的落点解析（P5-5）。
 *
 * 纯逻辑：只做「文件判定 + 绝对路径解析」，不触碰 DOM 之外的状态，便于独立验证。
 * 绝对路径来自壳层 `getPathForFile`（preload 桥接 webUtils）；桥不可用时返回 null，
 * 由调用方提示用户改用「从 VSIX 安装」按钮（不静默失败）。
 */

/** `.vsix` 扩展名判定（大小写不敏感，接受带路径的形态） */
export function isVsixPath(path: string): boolean {
	return /\.vsix$/i.test(path.trim());
}

/** 落点解析结果 */
export interface ExtVsixDropResult {
	/** 可安装的 .vsix 绝对路径（无命中时为 null） */
	path: string | null;
	/** 落点中的文件数（用于区分「拖了但非 .vsix」与「没拖文件」） */
	fileCount: number;
}

/**
 * 从落点文件列表解析出可安装的 .vsix 绝对路径。
 * 只取第一个命中项：一次拖放安装一个扩展，避免多包同时安装造成的进度/错误归因混乱。
 */
export function resolveVsixDropPath(
	files: readonly File[],
	getPathForFile: ((file: File) => string | null) | undefined
): ExtVsixDropResult {
	for (const file of files) {
		const absolute = getPathForFile?.(file) ?? null;
		if (absolute && isVsixPath(absolute)) {
			return { path: absolute, fileCount: files.length };
		}
	}
	return { path: null, fileCount: files.length };
}
