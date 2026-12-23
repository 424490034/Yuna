/**
 * useMarketSearch — 市场搜索数据流（Phase 5）。
 *
 * 输入防抖 + 竞态序号（旧响应不得覆盖新结果）；离开市场分区或清空关键词时清空结果。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { searchExtensions } from '../extensionsClient';
import type { ExtSearchItem } from '../extensionsClient';

/** 市场搜索防抖时长（与 VS Code 扩展视图接近的体感） */
const SEARCH_DEBOUNCE_MS = 300;

/** 市场搜索状态 */
export interface MarketSearchState {
	/** 搜索结果 */
	items: ExtSearchItem[];
	/** 搜索中 */
	loading: boolean;
	/** 失败原因 */
	error: string | null;
	/** 重试（递增令牌重跑搜索） */
	retry: () => void;
}

/** 市场搜索数据流 */
export function useMarketSearch(active: boolean, query: string): MarketSearchState {
	const [items, setItems] = useState<ExtSearchItem[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	/** 重试令牌：递增即重跑搜索 effect */
	const [retryToken, setRetryToken] = useState(0);
	/** 竞态序号 */
	const seqRef = useRef(0);

	useEffect(() => {
		if (!active) {
			return undefined;
		}
		const keyword = query.trim();
		if (!keyword) {
			setItems([]);
			setError(null);
			setLoading(false);
			return undefined;
		}
		const seq = ++seqRef.current;
		setLoading(true);
		const timer = window.setTimeout(() => {
			void searchExtensions(keyword)
				.then((result) => {
					if (seq !== seqRef.current) {
						return;
					}
					setItems(result);
					setError(null);
				})
				.catch((err: unknown) => {
					if (seq === seqRef.current) {
						setItems([]);
						setError(err instanceof Error && err.message ? err.message : String(err));
					}
				})
				.finally(() => {
					if (seq === seqRef.current) {
						setLoading(false);
					}
				});
		}, SEARCH_DEBOUNCE_MS);
		return () => window.clearTimeout(timer);
	}, [active, query, retryToken]);

	/** 重试：递增令牌重跑搜索 effect */
	const retry = useCallback(() => setRetryToken((token) => token + 1), []);

	// info 返回对象 memo 化：消费方 useCallback/useEffect 的依赖需保持稳定引用
	return useMemo(() => ({ items, loading, error, retry }), [items, loading, error, retry]);
}
