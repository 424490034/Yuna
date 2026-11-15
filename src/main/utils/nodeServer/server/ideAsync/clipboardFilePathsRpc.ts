/**
 * clipboardFilePathsRpc — 读取系统剪贴板中的文件路径（Windows CF_HDROP）。
 *
 * 仅 Windows 支持：经 Electron 剪贴板读取 FileNameW 原始缓冲后交给纯解析函数；
 * 读取失败或非 Windows 平台统一返回空列表，调用方按「无系统剪贴板文件」处理。
 */

import { clipboard } from 'electron';
import { parseClipboardFilePaths } from './clipboardFilePathsCore';

/** 系统剪贴板文件路径响应 */
export type ClipboardFilePathsResp = {
	/** 读取是否完成（失败也返回 true，仅以空列表表达无内容） */
	ok: boolean;
	/** 剪贴板中的绝对文件路径列表 */
	paths: string[];
};

/**
 * 读取系统剪贴板文件路径。
 * @param platform 平台标识（测试注入用，缺省 process.platform）
 * @param readBuffer 原始格式读取函数（测试注入用，缺省 Electron clipboard）
 */
export function readSystemClipboardFilePaths(
	platform: NodeJS.Platform = process.platform,
	readBuffer: (format: string) => Buffer = (format) => clipboard.readBuffer(format),
): string[] {
	if (platform !== 'win32') {
		return [];
	}
	try {
		return parseClipboardFilePaths(readBuffer('FileNameW'));
	} catch {
		return [];
	}
}

/** /clipboard/read/file-paths：读取系统剪贴板中的文件路径（POST） */
export default async function (): Promise<ClipboardFilePathsResp> {
	return { ok: true, paths: readSystemClipboardFilePaths() };
}
