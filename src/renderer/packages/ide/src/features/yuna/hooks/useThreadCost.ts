import { useCallback, useEffect, useRef, useState } from 'react';
import { axiosInstance } from '../../../config/setupAxios';
import { NodeIPCServerUrl } from '../../../consts/request';

/** 会话费用聚合 summary（与主进程 ThreadUsageSummary 一致） */
export type ThreadCostSummary = {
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
};

/** usageStats:threadCost 响应 */
export type ThreadCostResp = {
	ok: boolean;
	summary?: ThreadCostSummary;
	reason?: string;
	error?: string;
};

/** 轮询间隔（毫秒） */
const COST_POLL_MS = 8000;

/** 会话费用 hook 返回值 */
export type ThreadCostState = {
	/** 会话累计费用（元；null=统计关闭/无数据） */
	sessionCostCny: number | null;
	/** 三桶明细（元） */
	buckets: { cacheRead: number; input: number; output: number } | null;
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
	const [sessionCostCny, setSessionCostCny] = useState<number | null>(null);
	/** 三桶明细 */
	const [buckets, setBuckets] = useState<ThreadCostState['buckets']>(null);
	/** 会话切换标记（切换即立即刷新） */
	const lastThreadRef = useRef('');

	/** 拉取一次费用 */
	const fetchCost = useCallback(async () => {
		if (!threadId) {
			setSessionCostCny(null);
			setBuckets(null);
			return;
		}
		try {
			const { data } = await axiosInstance.post(NodeIPCServerUrl.IdeChatRpc, {
				action: 'usageStats:threadCost',
				args: [{ threadId, fromMs: 0 }],
				yunaWinId: readYunaWinId(),
			});
			if (data?.ok && data.summary && data.summary.turnCount > 0) {
				setSessionCostCny(data.summary.total);
				setBuckets({
					cacheRead: data.summary.cacheRead,
					input: data.summary.input,
					output: data.summary.output,
				});
			} else {
				setSessionCostCny(null);
				setBuckets(null);
			}
		} catch {
			// info 统计关闭（reason=disabled）或请求失败：静默隐藏 pill
			setSessionCostCny(null);
			setBuckets(null);
		}
	}, [threadId]);

	/** 轮询 + 会话切换即刷 */
	useEffect(() => {
		if (lastThreadRef.current !== threadId) {
			lastThreadRef.current = threadId;
		}
		void fetchCost();
		const timer = setInterval(() => {
			void fetchCost();
		}, COST_POLL_MS);
		return () => {
			clearInterval(timer);
		};
	}, [fetchCost, threadId]);

	return { sessionCostCny, buckets };
};
