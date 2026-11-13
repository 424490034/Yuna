/**
 * useExplorerHoverAutoExpand — 拖拽悬停自动展开：
 * 目录行悬停 500ms 自动展开（同目标不重臂），拖拽结束复原本次自动展开。
 */

import { useCallback, useRef } from 'react';
import { buildExpandedKey, type ExplorerRow } from '../flattenRows';
import { computeAutoCollapseKeys, type AutoExpandedEntry } from '../explorerDragAutoExpand';

/** 目录行悬停自动展开延时（拖拽悬停展开节奏） */
const HOVER_EXPAND_DELAY = 500;

/** hook 参数 */
export type UseExplorerHoverAutoExpandParams = {
	/** 展开集合（悬停前判定是否已展开） */
	expanded: ReadonlySet<string>;
	/** 确保目录已加载（自动展开前拉取子列表） */
	ensureDirLoaded: (rootKey: string, rel: string) => Promise<void>;
	/** 切换目录展开 */
	toggleDir: (rootKey: string, rel: string) => void;
};

/** hook 产出 */
export type UseExplorerHoverAutoExpandResult = {
	/** 处理目标行悬停（目录行触发延时展开；非目录或空目标清除计时） */
	handleHover: (row: ExplorerRow | null, rootKey: string) => void;
	/** 清除悬停自动展开计时 */
	clearHover: () => void;
	/** 仅当悬停行与给定行键一致时清除计时 */
	clearHoverForKey: (key: string) => void;
	/** 复原本次拖拽自动展开的目录（保留投放目标及祖先链） */
	restoreAutoExpanded: (preserveKeys?: ReadonlySet<string>) => void;
};

/**
 * 悬停自动展开 hook。
 * @param p 展开集合与目录加载/切换回调
 */
export function useExplorerHoverAutoExpand(p: UseExplorerHoverAutoExpandParams): UseExplorerHoverAutoExpandResult {
	const { expanded, ensureDirLoaded, toggleDir } = p;
	/** 悬停自动展开计时器（同目标不重臂；dragleave/drop/dragend 清除） */
	const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	/** 当前悬停行键（同目标连续 dragover 不重臂，保证 500ms 可达） */
	const hoverKeyRef = useRef<string | null>(null);
	/** 本次拖拽已自动展开的条目（显式保存根键与路径，防二次 toggle 收起；dragend 清空） */
	const autoExpandedRef = useRef<AutoExpandedEntry[]>([]);
	/** 展开集合镜像（拖拽结束复原时读取最新态，避免闭包过期） */
	const expandedRef = useRef(expanded);
	expandedRef.current = expanded;

	/** 清除悬停自动展开计时 */
	const clearHover = useCallback(() => {
		if (hoverTimerRef.current !== null) {
			clearTimeout(hoverTimerRef.current);
			hoverTimerRef.current = null;
		}
		hoverKeyRef.current = null;
	}, []);

	/** 仅当悬停行与给定行键一致时清除计时（行级拖离用） */
	const clearHoverForKey = useCallback(
		(key: string) => {
			if (hoverKeyRef.current === key) {
				clearHover();
			}
		},
		[clearHover],
	);

	/** 处理目标行悬停：目录行异目标时重新计时，非目录或空目标清除计时 */
	const handleHover = useCallback(
		(row: ExplorerRow | null, rootKey: string) => {
			if (row && row.node.kind === 'dir' && hoverKeyRef.current !== row.key) {
				clearHover();
				hoverKeyRef.current = row.key;
				const rel = row.node.rel;
				hoverTimerRef.current = setTimeout(() => {
					hoverKeyRef.current = null;
					const key = buildExpandedKey(rootKey, rel);
					/** 是否已记录为本次自动展开 */
					const alreadyAuto = autoExpandedRef.current.some((e) => e.rootKey === rootKey && e.rel === rel);
					if (!alreadyAuto && !expanded.has(key)) {
						autoExpandedRef.current.push({ rootKey, rel });
						void ensureDirLoaded(rootKey, rel).then(() => toggleDir(rootKey, rel));
					}
				}, HOVER_EXPAND_DELAY);
			} else if (!row || row.node.kind !== 'dir') {
				clearHover();
			}
		},
		[clearHover, ensureDirLoaded, expanded, toggleDir],
	);

	/**
	 * 复原本次拖拽自动展开的目录（仅原本折叠且当前仍展开的，避免影响用户手动展开）。
	 * @param preserveKeys 保留展开的目录键（投放目标及祖先链；投放后目标需保持可见）
	 */
	const restoreAutoExpanded = useCallback(
		(preserveKeys?: ReadonlySet<string>) => {
			const collapseEntries = computeAutoCollapseKeys(autoExpandedRef.current, expandedRef.current, preserveKeys);
			autoExpandedRef.current = [];
			collapseEntries.forEach((entry) => toggleDir(entry.rootKey, entry.rel));
		},
		[toggleDir],
	);

	return { handleHover, clearHover, clearHoverForKey, restoreAutoExpanded };
}
