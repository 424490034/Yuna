/**
 * useWriteClipboardFilePaths — 把文件绝对路径写入系统剪贴板（nodeServer POST 通道）。
 *
 * 用于资源管理器复制/剪切后让其他窗口可粘贴同一批文件；
 * 平台不支持或写入失败时静默返回 false，不影响主流程。
 */

import { useCallback } from 'react';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 写入系统剪贴板文件路径响应 */
export type WriteClipboardFilePathsResponse = {
	/** 是否写入成功 */
	ok?: boolean;
};

/**
 * 系统剪贴板文件路径写入器 hook。
 * @returns 按需写入并返回是否成功的稳定函数
 */
export function useWriteClipboardFilePaths(): (paths: string[]) => Promise<boolean> {
	const [, fetch] = useRequest<WriteClipboardFilePathsResponse, { paths: string[] }>(
		{ url: NodeIPCServerUrl.ClipboardWriteFilePaths, method: 'post' },
		{ manual: true },
	);
	return useCallback(
		async (paths: string[]) => {
			if (paths.length === 0) {
				return false;
			}
			try {
				const response = await fetch({ data: { paths } });
				return response.data?.ok === true;
			} catch {
				return false;
			}
		},
		[fetch],
	);
}
