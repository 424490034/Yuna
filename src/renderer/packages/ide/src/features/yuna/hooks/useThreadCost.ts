import { useCallback, useEffect, useRef, useState } from 'react';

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

/** shell.invoke 桥最小类型（与 yuna shell 契约一致） */
type ShellLike = { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };

/** 轮询间隔（毫秒） */
const COST_POLL_MS = 8000;

/** 会话费用 hook 返回值 */
export type ThreadCostState = {
	/** 会话累计费用（元；null=统计关闭/无数据） */
	sessionCostCny: number | null;
	/** 三桶明细（元） */
	buckets: { cacheRead: number; input: number; output: number } | null;
};

/**
 * 当前会话费用（usageStats:threadCost 轮询；shell 桥调用）
 * @param shell yuna shell 桥（可能为空：浏览器 mock）
 * @param threadId 当前会话 id（空=无会话不查询）
 */
export const useThreadCost = (
	shell: ShellLike | null | undefined,
	threadId: string,
): ThreadCostState => {
	/** 会话累计费用 */
	const [sessionCostCny, setSessionCostCny] = useState<number | null>(null);
	/** 三桶明细 */
	const [buckets, setBuckets] = useState<ThreadCostState['buckets']>(null);
	/** 会话切换标记（切换即重置累计起点） */
	const lastThreadRef = useRef('');

	/** 拉取一次费用 */
	const fetchCost = useCallback(async () => {
		if (!shell || !threadId) {
			return;
		}
		try {
			const resp = (await shell.invoke('usageStats:threadCost', {
				threadId,
				fromMs: 0,
			})) as ThreadCostResp;
			if (resp?.ok && resp.summary && resp.summary.turnCount > 0) {
				setSessionCostCny(resp.summary.total);
				setBuckets({
					cacheRead: resp.summary.cacheRead,
					input: resp.summary.input,
					output: resp.summary.output,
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
	}, [shell, threadId]);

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
