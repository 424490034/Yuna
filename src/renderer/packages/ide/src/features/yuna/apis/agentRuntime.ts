/** agentRuntime.ts — 智能体运行时观测 RPC hook（账户池 / worker 统计，只读） */

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';

/** 账户使用明细 */
export interface AgentRuntimeAccountStat {
	/** 账户 id */
	accountId: string;
	/** 当前并发占用 */
	active: number;
	/** 累计使用次数 */
	uses: number;
}

/** 单池运行时统计 */
export interface AgentRuntimePoolStats {
	/** 池 id */
	poolId: string;
	/** 当前并发占用 */
	active: number;
	/** 最近 60 秒使用次数 */
	usedThisMinute: number;
	/** 已产生用量的会话数 */
	sessions: number;
	/** 账户使用明细 */
	accounts: AgentRuntimeAccountStat[];
}

/** worker 池统计 */
export interface AgentRuntimeWorkerStats {
	/** 是否启用 */
	enabled: boolean;
	/** 当前 worker 数 */
	workers: number;
	/** 忙 worker 数 */
	busy: number;
	/** 空闲 worker 数 */
	idle: number;
	/** 等待队列数 */
	queued: number;
	/** 累计创建数 */
	created: number;
	/** 累计崩溃数 */
	crashed: number;
	/** 是否已关闭 */
	shutdown: boolean;
}

/** RPC 请求体 */
export interface AgentRuntimeRpcBody {
	/** 动作：accountPools / worker */
	action?: 'accountPools' | 'worker';
}

/** RPC 响应体 */
export interface AgentRuntimeRpcResponse {
	/** 是否成功 */
	ok: boolean;
	/** 失败原因 */
	error?: string;
	/** 账户池快照 */
	accountPools?: {
		/** 各池统计 */
		pools: AgentRuntimePoolStats[];
		/** 在途池租约数 */
		leases: number;
	};
	/** worker 池统计 */
	worker?: AgentRuntimeWorkerStats;
}

/** 账户池运行时统计 RPC */
export const useAgentAccountPoolStatsRpc = () =>
	useRequest<AgentRuntimeRpcResponse, AgentRuntimeRpcBody>(
		{
			url: NodeIPCServerUrl.IdeAgentRuntimeRpc,
			method: 'post',
			data: { action: 'accountPools' },
		},
		{ manual: true },
	);

/** worker 池运行时统计 RPC */
export const useAgentWorkerStatsRpc = () =>
	useRequest<AgentRuntimeRpcResponse, AgentRuntimeRpcBody>(
		{
			url: NodeIPCServerUrl.IdeAgentRuntimeRpc,
			method: 'post',
			data: { action: 'worker' },
		},
		{ manual: true },
	);
