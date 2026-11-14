/**
 * useExplorerSegmentNav — 压缩目录链分段焦点状态（←/→ 段间移动、Home/End 首末段、Esc 清除）。
 * 焦点切换到非压缩行或无焦点时自动收口。
 */

import { useCallback, useEffect, useState } from 'react';
import { resolveSegmentNav, type SegmentNavAction } from '../behaviorTable';
import type { ExplorerRow } from '../flattenRows';

/** 分段焦点状态（key=行 key，index=链段索引） */
export type ExplorerSegmentFocus = { key: string; index: number } | null;

/** hook 参数 */
export type UseExplorerSegmentNavParams = {
	/** 当前焦点行 key（null=无焦点） */
	focusKey: string | null;
	/** 当前可见行 */
	rows: ExplorerRow[];
};

/** hook 产出 */
export type UseExplorerSegmentNavResult = {
	/** 当前分段焦点状态 */
	state: ExplorerSegmentFocus;
	/** 行当前激活段索引（非激活行返回 undefined） */
	activeIndexFor: (key: string) => number | undefined;
	/** 应用分段导航动作；返回 false 表示退化为原有树行为 */
	applyKey: (key: string, trailLength: number, action: SegmentNavAction) => boolean;
	/** 清除分段焦点（Esc） */
	clear: () => void;
};

/**
 * 压缩链分段导航 hook。
 * @param p 焦点行与可见行
 */
export function useExplorerSegmentNav(p: UseExplorerSegmentNavParams): UseExplorerSegmentNavResult {
	/** 分段焦点状态 */
	const [state, setState] = useState<ExplorerSegmentFocus>(null);

	// 焦点行切换：压缩行默认落在末段（← 可直接回退段），非压缩行清除
	useEffect(() => {
		setState((prev) => {
			const row = p.focusKey ? p.rows.find((r) => r.key === p.focusKey) : undefined;
			if (!row || row.trail.length <= 1) {
				return prev === null ? prev : null;
			}
			if (prev && prev.key === row.key) {
				return prev;
			}
			return { key: row.key, index: row.trail.length - 1 };
		});
	}, [p.focusKey, p.rows]);

	/** 行当前激活段索引 */
	const activeIndexFor = useCallback(
		(key: string) => (state && state.key === key ? state.index : undefined),
		[state],
	);

	/** 应用分段导航动作 */
	const applyKey = useCallback(
		(key: string, trailLength: number, action: SegmentNavAction): boolean => {
			const result = resolveSegmentNav({
				action,
				trailLength,
				activeIndex: state && state.key === key ? state.index : null,
			});
			if (result.kind === 'fallback') {
				return false;
			}
			setState({ key, index: result.index });
			return true;
		},
		[state],
	);

	/** 清除分段焦点 */
	const clear = useCallback(() => setState(null), []);

	return { state, activeIndexFor, applyKey, clear };
}
