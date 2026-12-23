import { useCallback, useState } from 'react';
import { axiosInstance } from '../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useEventDrivenRefresh } from './useEventDrivenRefresh';

/** 会话级缓存效果指标（与主进程 ThreadCacheMetrics 一致） */
export type ThreadCacheMetrics = {
	/** 轮次请求数 */
	turns: number;
	/** 输入总量（含 cache，作命中率分母） */
	inputTokens: number;
	/** 缓存读取 token（命中量） */
	cacheReadTokens: number;
	/** 缓存写入 token */
	cacheWriteTokens: number;
	/** 主会话命中率（%）；无输入为 null */
	hitRate: number | null;
	/** 子代理轮次请求数（单列，不计入主会话命中率） */
	subagentTurns: number;
	/** 子代理输入总量 */
	subagentInputTokens: number;
	/** 子代理缓存读取 token */
	subagentCacheReadTokens: number;
	/** 子代理命中率（%）；无输入为 null */
	subagentHitRate: number | null;
	/** 预热请求数 */
	warmRequests: number;
	/** 预热命中缓存读取 token */
	warmCacheReadTokens: number;
};

/** 兜底轮询间隔（毫秒）：用量版本事件到达即时刷新，轮询仅兜底丢事件 */
const CACHE_METRICS_FALLBACK_MS = 30_000;

/** 从窗口地址解析 yunaWinId */
const readYunaWinId = (): string => {
	try {
		return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
	} catch {
		return '';
	}
};

/** 订阅主进程用量统计版本变更（事件到达后由合帧器刷新缓存指标） */
const subscribeUsageStatsChanged = (onChange: () => void): (() => void) => {
	const unsubscribe = window.yunaShell?.subscribeUsageStatsChanged?.(() => onChange());
	return () => unsubscribe?.();
};

/**
 * 当前会话缓存效果（直连 nodeServer /ide/chat/rpc；用量版本事件驱动 + 30s 兜底轮询）
 * @param threadId 当前会话 id（空=无会话不查询）
 * @returns 会话级缓存指标；统计关闭/失败/无数据为 null
 */
export const useThreadCacheMetrics = (threadId: string): ThreadCacheMetrics | null => {
	/** 会话级缓存指标 */
	const [metrics, setMetrics] = useState<ThreadCacheMetrics | null>(null);

	/** 拉取一次指标 */
	const fetchMetrics = useCallback(async () => {
		if (!threadId) {
			setMetrics(null);
			return;
		}
		try {
			const { data } = await axiosInstance.post(NodeIPCServerUrl.IdeChatRpc, {
				action: 'usageStats:threadMetrics',
				// info 主进程该 RPC 取 args[0] 字符串（不是 { threadId } 对象）
				args: [threadId],
				yunaWinId: readYunaWinId(),
			});
			if (
				data?.ok &&
				data.metrics &&
				(data.metrics.turns > 0 || (data.metrics.subagentTurns ?? 0) > 0)
			) {
				setMetrics(data.metrics as ThreadCacheMetrics);
			} else {
				setMetrics(null);
			}
		} catch {
			// info 统计关闭或请求失败：静默隐藏会话级指标
			setMetrics(null);
		}
	}, [threadId]);

	/** 用量版本变更即时刷新 + 30s 兜底轮询（会话切换由 sourceKey 触发重建） */
	useEventDrivenRefresh({
		enabled: true,
		fallbackMs: CACHE_METRICS_FALLBACK_MS,
		sourceKey: threadId,
		refresh: fetchMetrics,
		subscribe: subscribeUsageStatsChanged,
	});

	return metrics;
};
