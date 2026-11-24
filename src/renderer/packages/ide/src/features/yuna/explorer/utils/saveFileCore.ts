/**
 * saveFileCore — 保存链共享核心：写盘 → 保存版本登记 → 更新磁盘基线。
 * 上层流程（陈旧覆盖确认、dirty/draft 清理、提示与 git 刷新）仍由各调用方保持原样。
 */

import { setEditorDiskBaseline } from '../../utils/editorDiskBaseline';
import {
	getEditorDiskMeta,
	setEditorDiskMeta,
	type EditorDiskMeta,
	type EditorLineEnding,
} from '../../utils/editorDiskMeta';

/** 共享写盘参数 */
export type SaveFileCoreParams = {
	/** 主进程通道（缺省直接返回失败，不发起写盘） */
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 工作区相对路径 */
	filePath: string;
	/** 待写入内容 */
	content: string;
	/** 归属根键 */
	rootKey?: string;
	/** 只读 glob 配置（include 非空时随写盘请求下发主进程门禁） */
	readonlyGlobs?: { include: string[]; exclude: string[] };
	/** 磁盘基线键（缺省不登记基线） */
	baselineKey?: string;
	/** 显式写入编码（缺省取该基线键登记的读盘编码，避免主进程整读嗅探） */
	encoding?: string;
	/** 显式行尾类型（缺省取该基线键登记的读盘行尾，用于保持原换行） */
	lineEndings?: EditorLineEnding;
	/** 写盘成功后的保存版本登记回调 */
	onSaved?: () => void;
	/** 写盘失败上报（缺省静默） */
	onWriteError?: (error: string) => void;
};

/** 共享写盘结果 */
export type SaveFileCoreResult = { ok: boolean; error?: string };

/** 写盘响应（主进程返回磁盘元信息，用于刷新对账基线） */
type WriteFileResponse = {
	ok?: boolean;
	error?: string;
	encoding?: string;
	lineEndings?: string;
	size?: number;
	mtimeMs?: number;
};

/**
 * 写入单个文件并更新保存基线。
 * @param params 写盘参数
 */
export async function saveFileCore(params: SaveFileCoreParams): Promise<SaveFileCoreResult> {
	const { shell, filePath, content, rootKey, readonlyGlobs, baselineKey, onSaved, onWriteError } = params;
	/** 归一后的写入路径 */
	const targetPath = filePath.trim();
	if (!shell || !targetPath) {
		return { ok: false, error: 'unavailable' };
	}
	/** 该 tab 打开时登记的磁盘元信息（编码/行尾/对账基线来源） */
	const meta = baselineKey ? getEditorDiskMeta(baselineKey) : undefined;
	/** 写入编码：显式入参优先，其次读盘登记的编码，最后交主进程嗅探（空串） */
	const encoding = params.encoding ?? meta?.encoding ?? '';
	/** 目标行尾：显式入参优先，其次读盘登记的行尾（缺省不改写行尾） */
	const lineEndings = params.lineEndings ?? meta?.lineEndings;
	/** 写盘 options（只读 glob 仅在启用时下发；行尾在提供时下发） */
	const writeOptions: {
		rootKey?: string;
		readonlyGlobs?: { include: string[]; exclude: string[] };
		lineEndings?: EditorLineEnding;
	} = { rootKey };
	if (readonlyGlobs && readonlyGlobs.include.length > 0) {
		writeOptions.readonlyGlobs = readonlyGlobs;
	}
	if (lineEndings) {
		writeOptions.lineEndings = lineEndings;
	}
	const r = (await shell.invoke('fs:writeFile', targetPath, content, encoding, writeOptions)) as WriteFileResponse;
	if (r?.ok === false) {
		/** 写盘失败原因（缺省 unknown） */
		const error = r.error ?? 'unknown';
		onWriteError?.(error);
		return { ok: false, error };
	}
	onSaved?.();
	if (baselineKey) {
		setEditorDiskBaseline(baselineKey, content);
		/** 写盘响应携带的磁盘元信息（缺省回退原登记值，size/mtime 缺失时置 0 触发下次整读） */
		const nextMeta: EditorDiskMeta = {
			encoding: (r?.encoding ?? encoding) || 'utf8',
			lineEndings: (r?.lineEndings ?? lineEndings ?? meta?.lineEndings ?? 'none') as EditorLineEnding,
			size: typeof r?.size === 'number' ? r.size : 0,
			mtimeMs: typeof r?.mtimeMs === 'number' ? r.mtimeMs : 0,
		};
		setEditorDiskMeta(baselineKey, nextMeta);
	}
	return { ok: true };
}
