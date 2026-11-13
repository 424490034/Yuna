/**
 * useClipboardFilePaths — 读取系统剪贴板文件路径（nodeServer POST 通道）。
 * 失败或平台不支持时返回空数组，调用方按「无系统剪贴板文件」处理。
 */

import { useCallback } from 'react';
import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';

/** 系统剪贴板文件路径响应 */
export type ClipboardFilePathsResponse = {
	/** 读取是否完成 */
	ok?: boolean;
	/** 绝对文件路径列表 */
	paths?: string[];
};

/**
 * 系统剪贴板文件路径读取器 hook。
 * @returns 按需读取并返回路径列表的稳定函数
 */
export function useClipboardFilePaths(): () => Promise<string[]> {
	const [, fetch] = useRequest<ClipboardFilePathsResponse, Record<string, never>>(
		{ url: NodeIPCServerUrl.ClipboardReadFilePaths, method: 'post' },
		{ manual: true },
	);
	return useCallback(async () => {
		try {
			const response = await fetch({ data: {} });
			const paths = response.data?.paths;
			return Array.isArray(paths) ? paths : [];
		} catch {
			return [];
		}
	}, [fetch]);
}
