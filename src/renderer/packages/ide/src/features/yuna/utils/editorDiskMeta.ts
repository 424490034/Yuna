/**
 * 打开编辑器 tab 的磁盘元信息登记表。
 *
 * 记录首次打开（或还原/保存）时读到的编码、行尾与 size/mtime：
 * - 保存时透传编码与行尾，避免主进程整读嗅探并可保持原编码/换行；
 * - 对账时按 size/mtime 短路，磁盘未变即不再整读。
 */

import { EXTERNAL_ROOT_KEY, externalFileIdFor, fileIdFor, MAIN_ROOT_KEY } from './workspaceFolders';

/** 行尾类型（与主进程 textEncoding 判定口径一致） */
export type EditorLineEnding = 'LF' | 'CRLF' | 'mixed' | 'none';

/** 单个 tab 的磁盘元信息 */
export type EditorDiskMeta = {
	/** 读盘嗅探出的编码（写回时透传） */
	encoding: string;
	/** 读盘时判定的行尾类型（写回时按此归一化） */
	lineEndings: EditorLineEnding;
	/** 读盘/写盘时的字节大小（对账短路依据） */
	size: number;
	/** 读盘/写盘时的修改时间毫秒（对账短路依据） */
	mtimeMs: number;
};

/** tabId → 磁盘元信息 */
const metas = new Map<string, EditorDiskMeta>();

/** 由文件路径解析元信息键：外部文件按绝对路径标识，其余按根 + 相对路径 */
export function editorDiskMetaKey(relPath: string, rootKey?: string): string {
	return rootKey === EXTERNAL_ROOT_KEY
		? externalFileIdFor(relPath)
		: fileIdFor(rootKey ?? MAIN_ROOT_KEY, relPath);
}

/** 登记磁盘元信息（打开/保存/还原时覆盖） */
export function setEditorDiskMeta(tabId: string, meta: EditorDiskMeta): void {
	if (!tabId) {
		return;
	}
	metas.set(tabId, meta);
}

/** 读取磁盘元信息（未登记返回 undefined） */
export function getEditorDiskMeta(tabId: string): EditorDiskMeta | undefined {
	return metas.get(tabId);
}

/** 清除磁盘元信息（tab 终关/重置时调用） */
export function clearEditorDiskMeta(tabId: string): void {
	metas.delete(tabId);
}

/** 清空全部磁盘元信息（工作区切换等场景） */
export function clearAllEditorDiskMetas(): void {
	metas.clear();
}

/**
 * 磁盘是否相对基线未变化（size 与 mtimeMs 同时相等即短路）。
 * @param meta 登记基线（缺省视为无法确认，返回 false）
 * @param stat 当前磁盘元信息
 */
export function isDiskUnchangedSince(
	meta: EditorDiskMeta | undefined,
	stat: { size?: number; mtimeMs?: number } | undefined
): boolean {
	if (!meta || !stat) {
		return false;
	}
	return typeof stat.size === 'number' && typeof stat.mtimeMs === 'number'
		? stat.size === meta.size && stat.mtimeMs === meta.mtimeMs
		: false;
}
