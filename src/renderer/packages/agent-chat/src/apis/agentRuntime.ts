/** agentRuntime.ts — 智能体运行时观测 RPC hook（账户池 / worker 统计，只读） */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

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
	/** 当前未归还租约数 */
	activeLeases: number;
	/** 进入等待队列的 acquire 次数 */
	queuedAcquires: number;
	/** 排队累计时长（毫秒） */
	queueWaitMsTotal: number;
	/** 排队最长单次时长（毫秒） */
	queueWaitMsMax: number;
	/** 租约获取累计等待（毫秒） */
	leaseWaitMsTotal: number;
	/** 租约获取最长等待（毫秒） */
	leaseWaitMsMax: number;
	/** 复用已存在 worker 交付租约次数 */
	reused: number;
	/** worker 复用率 */
	reuseRate: number;
	/** 空闲超时回收的 worker 数 */
	idleReclaimed: number;
	/** 发现不健康 worker 的次数 */
	healthFailures: number;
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
