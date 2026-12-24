/** blobBroker.ts — 图像外链托管统计/清理 RPC hook（nodeServer POST 通道）。 */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 单一来源统计 */
export interface BlobBrokerSourceStatsPayload {
	uploads: number;
	hits: number;
	inlineBytes: number;
	referenceBytes: number;
	savedBytes: number;
}

/** 统计快照 */
export interface BlobBrokerStatsPayload {
	entries: number;
	hits: number;
	uploads: number;
	failures: number;
	inlineBytes: number;
	referenceBytes: number;
	remoteBytes: number;
	savedBytes: number;
	failuresByReason: Record<string, number>;
	bySource: Record<string, BlobBrokerSourceStatsPayload>;
	updatedAt: number;
}

/** 配置摘要（不含令牌） */
export interface BlobBrokerConfigPayload {
	enabled: boolean;
	priority: string[];
	providerFiles: { openai: boolean; anthropic: boolean };
	selfHostedEndpoint: string;
	selfHostedFieldName: string;
	cacheCapacityBytes: number;
	ttlHours: number;
	/** 自托管令牌加密存储是否可用（false 时保存会被主进程拒绝） */
	tokenEncryptionAvailable: boolean;
}

/** RPC 请求体 */
export interface BlobBrokerRpcBody {
	/** 动作 */
	action?: 'stats' | 'clear' | 'clear-unsupported';
}

/** RPC 响应体 */
export interface BlobBrokerRpcResponse {
	ok: boolean;
	error?: string;
	cleared?: number;
	clearedUnsupported?: number;
	stats?: BlobBrokerStatsPayload;
	config?: BlobBrokerConfigPayload;
	remoteReferenceUnsupported?: string[];
}

/** 统计/清理 RPC hook */
export const useBlobBrokerRpc = () =>
	useRequest<BlobBrokerRpcResponse, BlobBrokerRpcBody>(
		{
			url: NodeIPCServerUrl.IdeBlobBrokerRpc,
			method: 'post',
			data: { action: 'stats' },
		},
		{ manual: true },
	);
