/**
 * saveFileCore — 保存链共享核心：写盘 → 保存版本登记 → 更新磁盘基线。
 * 上层流程（陈旧覆盖确认、dirty/draft 清理、提示与 git 刷新）仍由各调用方保持原样。
 */

import { setEditorDiskBaseline } from '../../utils/editorDiskBaseline';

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
	/** 写盘成功后的保存版本登记回调 */
	onSaved?: () => void;
	/** 写盘失败上报（缺省静默） */
	onWriteError?: (error: string) => void;
};

/** 共享写盘结果 */
export type SaveFileCoreResult = { ok: boolean; error?: string };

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
	/** 写盘 options（只读 glob 仅在启用时下发，保持旧调用参数形状不变） */
	const writeOptions: { rootKey?: string; readonlyGlobs?: { include: string[]; exclude: string[] } } = { rootKey };
	if (readonlyGlobs && readonlyGlobs.include.length > 0) {
		writeOptions.readonlyGlobs = readonlyGlobs;
	}
	const r = (await shell.invoke('fs:writeFile', targetPath, content, '', writeOptions)) as {
		ok?: boolean;
		error?: string;
	};
	if (r?.ok === false) {
		/** 写盘失败原因（缺省 unknown） */
		const error = r.error ?? 'unknown';
		onWriteError?.(error);
		return { ok: false, error };
	}
	onSaved?.();
	if (baselineKey) {
		setEditorDiskBaseline(baselineKey, content);
	}
	return { ok: true };
}
