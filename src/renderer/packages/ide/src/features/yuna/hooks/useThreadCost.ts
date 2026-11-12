import { useCallback, useEffect, useRef, useState } from 'react';
import { axiosInstance } from '../../../config/setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';
import {
	normalizePriceCurrency,
	type PriceCurrency,
} from '../../../../../../../shared/ide/petPricing';

/** 会话费用聚合 summary（与主进程 ThreadUsageSummary 一致） */
export type ThreadCostSummary = {
	/** 统计币种 */
	currency?: string;
	inputTokens: number;
	outputTokens: number;
	cacheReadTokens: number;
	cacheWriteTokens: number;
	turnCount: number;
	input: number;
	output: number;
	cacheRead: number;
	cacheWrite: number;
	total: number;
	/** 相对全量未缓存输入的缓存节省金额 */
	saved?: number;
};

/** usageStats:threadCost 响应 */
export type ThreadCostResp = {
	ok: boolean;
	summary?: ThreadCostSummary;
	/** 最近一轮（turn / turn-error）汇总 */
	lastTurn?: ThreadCostSummary | null;
	reason?: string;
	error?: string;
};

/** 轮询间隔（毫秒） */
const COST_POLL_MS = 8000;

/** 会话费用四桶金额（全局币种） */
export type ThreadCostBuckets = {
	cacheRead: number;
	cacheWrite: number;
	input: number;
	output: number;
};

/** 会话费用四桶 token */
export type ThreadCostTokens = {
	cacheRead: number;
	cacheWrite: number;
	input: number;
	output: number;
};

/** 会话费用 hook 返回值 */
export type ThreadCostState = {
	/** 会话累计费用（全局币种；null=统计关闭/无数据） */
	sessionCost: number | null;
	/** 最近一轮费用（全局币种；null=暂无轮次） */
	turnCost: number | null;
	/** 费用币种 */
	currency: PriceCurrency;
	/** 四桶明细（全局币种） */
	buckets: ThreadCostBuckets | null;
	/** 四桶 token */
	tokens: ThreadCostTokens | null;
	/** 缓存节省金额（全局币种；null=无数据） */
	saved: number | null;
};

/** 从窗口地址解析 yunaWinId（与 platformYunaShell 同款口径） */
const readYunaWinId = (): string => {
	try {
		return new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
	} catch {
		return '';
	}
};

/**
 * 当前会话费用（直连 nodeServer /ide/chat/rpc 轮询；不经 shell 委托链）
 * @param threadId 当前会话 id（空=无会话不查询）
 */
export const useThreadCost = (threadId: string): ThreadCostState => {
	/** 会话累计费用 */
	const [sessionCost, setSessionCost] = useState<number | null>(null);
	/** 最近一轮费用 */
	const [turnCost, setTurnCost] = useState<number | null>(null);
	/** 费用币种（默认美元） */
	const [currency, setCurrency] = useState<PriceCurrency>('USD');
	/** 四桶明细 */
	const [buckets, setBuckets] = useState<ThreadCostState['buckets']>(null);
	/** 四桶 token */
	const [tokens, setTokens] = useState<ThreadCostState['tokens']>(null);
	/** 缓存节省 */
	const [saved, setSaved] = useState<number | null>(null);
	/** 会话切换标记（切换即立即刷新） */
	const lastThreadRef = useRef('');

	/** 拉取一次费用 */
	const fetchCost = useCallback(async () => {
		if (!threadId) {
			setSessionCost(null);
			setTurnCost(null);
			setBuckets(null);
			setTokens(null);
			setSaved(null);
			return;
		}
		try {
			const response = await axiosInstance.post(NodeIPCServerUrl.IdeChatRpc, {
				action: 'usageStats:threadCost',
				args: [{ threadId, fromMs: 0 }],
				yunaWinId: readYunaWinId(),
			});
			const data = response.data as ThreadCostResp | undefined;
			const summary = data?.summary;
			if (data?.ok && summary && summary.turnCount > 0) {
				setSessionCost(summary.total);
				setTurnCost(data.lastTurn?.total ?? null);
				setCurrency(normalizePriceCurrency(summary.currency));
				setBuckets({
					cacheRead: summary.cacheRead,
					cacheWrite: summary.cacheWrite,
					input: summary.input,
					output: summary.output,
				});
				setTokens({
					cacheRead: summary.cacheReadTokens,
					cacheWrite: summary.cacheWriteTokens,
					input: summary.inputTokens,
					output: summary.outputTokens,
				});
				setSaved(summary.saved ?? 0);
			} else {
				setSessionCost(null);
				setTurnCost(null);
				setBuckets(null);
				setTokens(null);
				setSaved(null);
			}
		} catch {
			// info 统计关闭（reason=disabled）或请求失败：静默隐藏 pill
			setSessionCost(null);
			setTurnCost(null);
			setBuckets(null);
			setTokens(null);
			setSaved(null);
		}
	}, [threadId]);

	/** 轮询 + 会话切换即刷 + 用量版本变更即刷 */
	useEffect(() => {
		if (lastThreadRef.current !== threadId) {
			lastThreadRef.current = threadId;
		}
		void fetchCost();
		const timer = setInterval(() => {
			void fetchCost();
		}, COST_POLL_MS);
		// info 轮次写入后主进程递增用量版本：立即刷新，避免「本轮」最长等 8s
		const unsubscribe = window.yunaShell?.subscribeUsageStatsChanged?.(() => {
			void fetchCost();
		});
		return () => {
			clearInterval(timer);
			unsubscribe?.();
		};
	}, [fetchCost, threadId]);

	return { sessionCost, turnCost, currency, buckets, tokens, saved };
};
