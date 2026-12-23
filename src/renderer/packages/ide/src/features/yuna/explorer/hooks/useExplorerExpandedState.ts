/**
 * useExplorerExpandedState — 展开集合状态与持久化：
 * 工作区切换重读、防抖写入、卸载落盘，以及展开态恢复加载器接线。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { readPersistedTreeState, writePersistedTreeState } from '../treeStatePersistence';
import { useTreeStateRestore, type TreeRestoreLoadStatus } from '../useTreeStateRestore';

/** 展开态持久化防抖时长（毫秒） */
const TREE_STATE_PERSIST_DEBOUNCE_MS = 300;

/** hook 参数 */
export type UseExplorerExpandedStateParams = {
	/** 工作区持久化标识（空串=不持久化） */
	treeWorkspaceKey: string;
	/** 当前根键清单（恢复加载器解析复合键用） */
	rootKeys: readonly string[];
	/** 确保目录已加载并返回结果状态（恢复加载器用） */
	ensureDirLoadedStatus: (rootKey: string, rel: string) => Promise<TreeRestoreLoadStatus>;
	/** 恢复窗口进入（开启 bump 去抖；可选，缺省不去抖保持旧行为） */
	beginRestoreWindow?: () => void;
	/** 恢复窗口结束（冲刷去抖的 bump；与 beginRestoreWindow 成对） */
	endRestoreWindow?: () => void;
};

/** hook 产出 */
export type UseExplorerExpandedStateResult = {
	/** 展开集合（键 rootKey:rel） */
	expanded: ReadonlySet<string>;
	/** 展开集合镜像（异步回调读取最新值） */
	expandedRef: { current: ReadonlySet<string> };
	/** 展开集合统一写入口（返回原引用时跳过 setState） */
	applyExpanded: (updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => void;
	/** 触发恢复装载扫描（根目录就绪后调用） */
	bumpRestoreEpoch: () => void;
};

/**
 * 展开集合状态 hook。
 * @param p 工作区标识/根键清单/目录加载状态查询
 */
export function useExplorerExpandedState(p: UseExplorerExpandedStateParams): UseExplorerExpandedStateResult {
	const { treeWorkspaceKey, rootKeys, ensureDirLoadedStatus } = p;
	/** 展开态恢复世代（根目录加载完成后自增，驱动恢复加载器） */
	const [restoreEpoch, setRestoreEpoch] = useState(0);
	/** 展开集合（挂载时从工作区持久化恢复） */
	const [expanded, setExpandedState] = useState<ReadonlySet<string>>(() => readPersistedTreeState(treeWorkspaceKey));
	/** 展开集合镜像（applyExpanded 同步维护，恢复与行匹配读取） */
	const expandedRef = useRef<ReadonlySet<string>>(expanded);
	/** 已应用持久化状态的工作区标识（工作区切换检测基准） */
	const restoredWorkspaceKeyRef = useRef(treeWorkspaceKey);
	/** 当前工作区标识镜像（防抖写入/卸载落盘读取最新值） */
	const workspaceKeyRef = useRef(treeWorkspaceKey);
	workspaceKeyRef.current = treeWorkspaceKey;
	/** 上次已持久化的展开集合引用（相同引用跳过重复写） */
	const lastPersistedSetRef = useRef<ReadonlySet<string>>(expandedRef.current);
	/** 上次已持久化的工作区标识 */
	const lastPersistedKeyRef = useRef(treeWorkspaceKey);
	/** 展开态防抖写入计时器 */
	const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 展开集合统一写入口：updater 基于镜像计算，返回原引用时跳过 setState（bail-out 防死循环） */
	const applyExpanded = useCallback((updater: (prev: ReadonlySet<string>) => ReadonlySet<string>) => {
		const next = updater(expandedRef.current);
		if (next === expandedRef.current) {
			return;
		}
		expandedRef.current = next;
		setExpandedState(next);
	}, []);

	/** bump 恢复世代（根目录就绪后触发恢复加载器扫描） */
	const bumpRestoreEpoch = useCallback(() => setRestoreEpoch((v) => v + 1), []);

	// 工作区切换：先把旧工作区待写状态落盘，再重读目标工作区展开集合（避免串工作区）
	useEffect(() => {
		if (treeWorkspaceKey === restoredWorkspaceKeyRef.current) {
			return;
		}
		/** 切换前的工作区标识 */
		const previousKey = restoredWorkspaceKeyRef.current;
		if (previousKey) {
			writePersistedTreeState(previousKey, expandedRef.current);
		}
		restoredWorkspaceKeyRef.current = treeWorkspaceKey;
		if (persistTimerRef.current) {
			clearTimeout(persistTimerRef.current);
			persistTimerRef.current = null;
		}
		applyExpanded(() => readPersistedTreeState(treeWorkspaceKey));
		// 记录基准：本次恢复不算用户改动，防抖写入不会把旧集合写进新键
		lastPersistedKeyRef.current = treeWorkspaceKey;
		lastPersistedSetRef.current = expandedRef.current;
	}, [treeWorkspaceKey, applyExpanded]);

	// 展开态变化：防抖持久化（引用未变或工作区未变时跳过重复写）
	useEffect(() => {
		if (!treeWorkspaceKey) {
			return;
		}
		if (lastPersistedKeyRef.current === treeWorkspaceKey && lastPersistedSetRef.current === expanded) {
			return;
		}
		if (persistTimerRef.current) {
			clearTimeout(persistTimerRef.current);
		}
		persistTimerRef.current = setTimeout(() => {
			persistTimerRef.current = null;
			// 定时器触发时读最新镜像，避免闭包持有过期集合
			lastPersistedKeyRef.current = treeWorkspaceKey;
			lastPersistedSetRef.current = expandedRef.current;
			writePersistedTreeState(treeWorkspaceKey, expandedRef.current);
		}, TREE_STATE_PERSIST_DEBOUNCE_MS);
		return () => {
			if (persistTimerRef.current) {
				clearTimeout(persistTimerRef.current);
				persistTimerRef.current = null;
			}
		};
	}, [expanded, treeWorkspaceKey]);

	// 卸载：把防抖窗口内的最新展开态落盘（切换工作区由上方 effect 负责）
	useEffect(() => {
		return () => {
			if (persistTimerRef.current) {
				clearTimeout(persistTimerRef.current);
				persistTimerRef.current = null;
			}
			/** 卸载时的工作区标识 */
			const key = workspaceKeyRef.current;
			if (!key) {
				return;
			}
			if (lastPersistedKeyRef.current === key && lastPersistedSetRef.current === expandedRef.current) {
				return;
			}
			writePersistedTreeState(key, expandedRef.current);
		};
	}, []);

	/** 移除陈旧展开键（恢复加载返回 not-found 时清理） */
	const pruneExpandedKey = useCallback(
		(key: string) => {
			applyExpanded((prev) => {
				if (!prev.has(key)) {
					return prev;
				}
				const next = new Set(prev);
				next.delete(key);
				return next;
			});
		},
		[applyExpanded],
	);

	// 展开态恢复加载：根目录加载完成后补齐持久化展开目录的子项，并清理已不存在的陈旧键
	useTreeStateRestore({
		workspaceKey: treeWorkspaceKey,
		restoreEpoch,
		// info 读镜像而非渲染闭包：工作区切换 effect 与恢复 effect 同批执行，闭包内的 expanded 仍是旧值
		getExpanded: () => expandedRef.current,
		rootKeys,
		ensureDirLoadedStatus,
		onPruneKey: pruneExpandedKey,
		beginRestoreWindow: p.beginRestoreWindow,
		endRestoreWindow: p.endRestoreWindow,
	});

	return { expanded, expandedRef, applyExpanded, bumpRestoreEpoch };
}
