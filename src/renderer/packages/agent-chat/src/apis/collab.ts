/** collab.ts — 协作会话共享 RPC（nodeServer POST 通道）。 */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { CollabRpcBody, CollabRpcResponse } from '../types/collabTypes';

/** 协作 RPC hook（手动触发，避免打开设置页即请求） */
export const useCollabRpc = () =>
	useRequest<CollabRpcResponse, CollabRpcBody>(
		{
			url: NodeIPCServerUrl.IdeCollabRpc,
			method: 'post',
		},
		{ manual: true },
	);
