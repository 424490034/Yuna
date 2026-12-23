// info 生态 RPC（发现清单 + 工作区钩子状态）请求封装
import { useCallback } from 'react';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { EcosystemRpcAction, EcosystemRpcResponse } from '../types/ecosystemTypes';

/** 请求体 */
export interface EcosystemRpcBody {
	/** 动作 */
	action: EcosystemRpcAction;
	/** 调用窗口 id */
	yunaWinId?: string;
	/** 动作附加参数 */
	payload?: Record<string, unknown>;
}

/**
 * 读取当前窗口 id
 *
 * @returns 窗口 id 或 undefined
 */
function readYunaWinId(): string | undefined {
	try {
		const value = new URLSearchParams(window.location.search).get('yunaWinId');
		return value && value.length > 0 ? value : undefined;
	} catch {
		return undefined;
	}
}

/** 生态 RPC 调用结果 */
export interface EcosystemRpcApi {
	/** 最近一次响应 */
	data: EcosystemRpcResponse | undefined;
	/** 是否请求中 */
	loading: boolean;
	/** 请求错误 */
	error: unknown;
	/** 调用指定动作 */
	call: (
		action: EcosystemRpcAction,
		payload?: Record<string, unknown>,
	) => Promise<EcosystemRpcResponse>;
}

/**
 * 生态 RPC hook（手动触发，动作驱动）
 *
 * @returns 调用封装
 */
export function useEcosystemRpc(): EcosystemRpcApi {
	const [{ data, loading, error }, fetch] = useRequest<EcosystemRpcResponse, EcosystemRpcBody>(
		{
			url: NodeIPCServerUrl.IdeEcosystemRpc,
			method: 'post',
			data: { action: 'getState', yunaWinId: readYunaWinId() },
		},
		{ manual: true, withAuth: false },
	);

	const call = useCallback(
		async (
			action: EcosystemRpcAction,
			payload?: Record<string, unknown>,
		): Promise<EcosystemRpcResponse> => {
			const response = await fetch({
				url: NodeIPCServerUrl.IdeEcosystemRpc,
				method: 'post',
				data: {
					action,
					yunaWinId: readYunaWinId(),
					...(payload ? { payload } : {}),
				},
			});
			return response.data;
		},
		[fetch],
	);

	return { data, loading, error, call };
}
