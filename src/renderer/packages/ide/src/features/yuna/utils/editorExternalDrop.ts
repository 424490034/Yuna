/**
 * editorExternalDrop — 编辑器区接收操作系统文件拖放的纯逻辑。
 *
 * 与资源管理器拖放（explorerDropImport）的区别：编辑器区不做导入复制，
 * 而是按 VS Code 语义原地处理——文件直接打开进编辑器，文件夹打开为工作区。
 * 拖拽判定复用 isExternalFilesDrag（dragover 阶段只暴露类型，读不到内容）。
 */

/** 落点条目：file 供 shell.getPathForFile 解析绝对路径，isDirectory 供区分文件夹 */
export type ExternalDropEntry = { file: File; isDirectory: boolean };

/**
 * 提取落点条目：
 * 优先按 items 逐项探测（webkitGetAsEntry 可判定目录，Chromium/Electron 均支持），
 * 探测不到任何条目时回落 files（此时一律按文件处理，避免把文件误当文件夹去开工作区）。
 */
export function collectExternalDropEntries(dataTransfer: DataTransfer): ExternalDropEntry[] {
	const entries: ExternalDropEntry[] = [];
	for (const item of Array.from(dataTransfer.items ?? [])) {
		if (item.kind !== 'file') {
			continue;
		}
		const file = item.getAsFile();
		if (!file) {
			continue;
		}
		// info webkitGetAsEntry 在部分来源不可用，此时按文件处理（不弹工作区打开）
		const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
		entries.push({ file, isDirectory: entry?.isDirectory === true });
	}
	if (entries.length > 0) {
		return entries;
	}
	return Array.from(dataTransfer.files ?? []).map((file) => ({ file, isDirectory: false }));
}

/** 落点条目分类：目录=打开为工作区，文件=原地打开（VS Code 资源投放语义） */
export function splitExternalDropEntries(entries: ExternalDropEntry[]): {
	directories: File[];
	files: File[];
} {
	const directories: File[] = [];
	const files: File[] = [];
	for (const entry of entries) {
		if (entry.isDirectory) {
			directories.push(entry.file);
		} else {
			files.push(entry.file);
		}
	}
	return { directories, files };
}

/**
 * 解析落点条目的绝对路径（壳层 getPathForFile 桥接 preload webUtils；不可用时返回空数组）。
 * 不可解析即丢弃：没有绝对路径就无法原地读写，静默返回由调用方兜底。
 */
export function resolveExternalDropPaths(
	entries: ExternalDropEntry[],
	getPathForFile: ((file: File) => string | null) | undefined,
): string[] {
	const paths: string[] = [];
	for (const entry of entries) {
		const abs = getPathForFile?.(entry.file) ?? null;
		if (abs) {
			paths.push(abs);
		}
	}
	return paths;
}
