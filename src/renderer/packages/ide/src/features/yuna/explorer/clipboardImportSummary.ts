/**
 * clipboardImportSummary — 系统剪贴板文件导入确认清单（纯函数，无副作用）：
 * 把绝对路径折算为文件名清单（限条数并给出溢出数量），同时携带目标工作区相对目录。
 */

/** 清单默认展示条目上限 */
export const CLIPBOARD_IMPORT_NAME_LIMIT = 20;

/** 导入确认清单 */
export type ClipboardImportSummary = {
	/** 展示用文件名（已截断到上限） */
	names: string[];
	/** 超出展示上限的条目数 */
	overflowCount: number;
	/** 目标工作区相对目录（根目录为空串） */
	destRel: string;
};

/**
 * 取绝对路径末段文件名（兼容 Windows 反斜杠与 POSIX 正斜杠）。
 * @param absPath 绝对路径
 */
export function clipboardEntryName(absPath: string): string {
	const segments = absPath.replace(/\\/g, '/').split('/').filter(Boolean);
	return segments[segments.length - 1] ?? absPath;
}

/**
 * 生成导入确认清单。
 * @param paths 待导入绝对路径列表
 * @param destRel 目标工作区相对目录（根目录为空串）
 * @param limit 展示条目上限
 */
export function summarizeClipboardImport(
	paths: readonly string[],
	destRel: string,
	limit: number = CLIPBOARD_IMPORT_NAME_LIMIT,
): ClipboardImportSummary {
	/** 生效上限（至少展示 1 条，异常入参回落默认值） */
	const safeLimit = Math.max(1, Math.floor(limit) || CLIPBOARD_IMPORT_NAME_LIMIT);
	return {
		names: paths.slice(0, safeLimit).map(clipboardEntryName),
		overflowCount: Math.max(0, paths.length - safeLimit),
		destRel,
	};
}
