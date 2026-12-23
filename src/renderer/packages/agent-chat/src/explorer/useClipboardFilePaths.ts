/**
 * useClipboardFilePaths — 读取系统剪贴板文件路径（nodeServer POST 通道）。
 * 失败或平台不支持时返回空数组；调用方在用户主动粘贴时传入提示通道，避免静默失败。
 */

import { useCallback, useRef } from 'react';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 系统剪贴板文件路径响应 */
export type ClipboardFilePathsResponse = {
	/** 读取是否完成（false 表示平台不支持或读取失败） */
	ok?: boolean;
	/** 绝对文件路径列表 */
	paths?: string[];
};

/** 读取器配置（提示文案与通道成对提供时才提示） */
export type ClipboardFilePathsOptions = {
	/** 读取失败提示通道（用户主动粘贴时传入；缺省静默） */
	notifyError?: (message: string) => void;
	/** 读取失败提示文案 */
	errorMessage?: string;
};

/**
 * 系统剪贴板文件路径读取器 hook。
 * @param options 失败提示通道与文案（可选）
 * @returns 按需读取并返回路径列表的稳定函数
 */
export function useClipboardFilePaths(options: ClipboardFilePathsOptions = {}): () => Promise<string[]> {
	const [, fetch] = useRequest<ClipboardFilePathsResponse, Record<string, never>>(
		{ url: NodeIPCServerUrl.ClipboardReadFilePaths, method: 'post' },
		{ manual: true },
	);
	/** 最新配置快照（避免读取函数随配置对象重建） */
	const optionsRef = useRef(options);
	optionsRef.current = options;
	return useCallback(async () => {
		/** 失败提示（通道与文案齐备时生效） */
		const notifyFailure = () => {
			const { notifyError, errorMessage } = optionsRef.current;
			if (notifyError && errorMessage) {
				notifyError(errorMessage);
			}
		};
		try {
			const response = await fetch({ data: {} });
			if (response.data?.ok === false) {
				notifyFailure();
				return [];
			}
			const paths = response.data?.paths;
			return Array.isArray(paths) ? paths : [];
		} catch {
			notifyFailure();
			return [];
		}
	}, [fetch]);
}
