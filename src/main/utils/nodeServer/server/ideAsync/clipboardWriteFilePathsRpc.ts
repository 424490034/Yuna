/**
 * clipboardWriteFilePathsRpc — 把文件绝对路径写入系统剪贴板（Windows CF_HDROP）。
 *
 * 经 Electron clipboard.writeBuffer('FileNameW', ...) 写入文件列表；
 * 非 Windows 或写入失败返回 ok:false，调用方静默处理。
 */

import { clipboard } from 'electron';
import { writeClipboardFilePaths } from './clipboardFilePathBufferCore';

/** 写入系统剪贴板文件路径响应 */
export type ClipboardWriteFilePathsResp = {
	/** 是否写入成功 */
	ok: boolean;
};

/** 写入请求体（nodeServer 处理器入参） */
type ClipboardWriteFilePathsRequest = {
	requestBody?: { body?: { paths?: unknown } };
};

/**
 * 提取请求体中的绝对路径列表（丢弃非字符串与空串）。
 * @param body 请求体
 */
function pathsFromBody(body: unknown): string[] {
	const raw = (body as { paths?: unknown } | null | undefined)?.paths;
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw.filter((value): value is string => typeof value === 'string' && value.trim() !== '');
}

/** /clipboard/write/file-paths：写入系统剪贴板文件列表（POST） */
export default async function (request: ClipboardWriteFilePathsRequest): Promise<ClipboardWriteFilePathsResp> {
	const paths = pathsFromBody(request?.requestBody?.body);
	const ok = writeClipboardFilePaths(process.platform, (format, buffer) => clipboard.writeBuffer(format, buffer), paths);
	return { ok };
}
