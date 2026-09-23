import { useCallback, useEffect, useMemo, useState } from 'react';

/** yunaShell API 类型（与渲染层 Window['yunaShell'] 一致） */
type Shell = NonNullable<Window['yunaShell']>;

/** settings 顶层键（扁平补丁结构下整键替换） */
const SEARCH_HISTORY_KEY = 'searchHistory';
/** 每组历史上限 */
const SEARCH_HISTORY_LIMIT = 20;

/** 搜索历史四组（query/replace/include/exclude） */
export interface SearchHistoryState {
	query: string[];
	replace: string[];
	include: string[];
	exclude: string[];
}

/** 历史记录组别 */
export type SearchHistoryKind = keyof SearchHistoryState;

/** 空历史（加载失败/未记录时兜底） */
const EMPTY_HISTORY: SearchHistoryState = { query: [], replace: [], include: [], exclude: [] };

/** 收窄未知值为历史形状（非法字段回退空数组） */
function normalizeHistory(value: unknown): SearchHistoryState {
	const raw = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
	const pick = (key: string): string[] =>
		Array.isArray(raw[key]) ? (raw[key] as unknown[]).filter((v): v is string => typeof v === 'string') : [];
	return { query: pick('query'), replace: pick('replace'), include: pick('include'), exclude: pick('exclude') };
}

/**
 * 搜索历史（settings workspace 域 searchHistory 键；query/replace/include/exclude
 * 四组各存最近 20 条，去重置顶）。读写均经 settings:get/set（scope: workspace）。
 */
export function useSearchHistory(shell: Shell | undefined) {
	const [history, setHistory] = useState<SearchHistoryState>(EMPTY_HISTORY);

	/** 挂载/换窗时加载（读取当前工作区覆盖层合并快照中的 searchHistory 键） */
	useEffect(() => {
		if (!shell) {
			return;
		}
		let cancelled = false;
		void (async () => {
			const r = (await shell.invoke('settings:get')) as { searchHistory?: unknown } | null;
			if (!cancelled) {
				setHistory(normalizeHistory(r?.searchHistory));
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [shell]);

	/** 记录一条历史（空值忽略；去重置顶；截断上限；写回 workspace 域） */
	const record = useCallback(
		(kind: SearchHistoryKind, value: string) => {
			const trimmed = value.trim();
			if (!trimmed) {
				return;
			}
			setHistory((prev) => {
				const next: SearchHistoryState = {
					query: prev.query,
					replace: prev.replace,
					include: prev.include,
					exclude: prev.exclude,
				};
				next[kind] = [trimmed, ...prev[kind].filter((v) => v !== trimmed)].slice(0, SEARCH_HISTORY_LIMIT);
				void shell?.invoke('settings:set', { [SEARCH_HISTORY_KEY]: next }, { scope: 'workspace' });
				return next;
			});
		},
		[shell],
	);

	return useMemo(() => ({ history, record }), [history, record]);
}
