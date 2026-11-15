/**
 * useScmGraphData — SCM Graph 数据源：分页提交、上游差异与提交详情。
 *
 * 分页按 skip 递增拉取首页后续页；请求代际失配的迟到响应整包丢弃，
 * 并在丢弃后补拉首页，避免换根 / 换引用过滤 / 视图重新可见时出现串页。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EMPTY_GRAPH_STATE, layoutGraph, type GraphLayoutState } from '../../../../utils/scmGraphLayout';
import { buildIncomingCommits, readOutgoingHashes, readResponseError, readRangeList, type LogGraphResponse, type ShowCommitResponse } from './graphRange';
import { collectRefs } from './graphRefs';
import type { GraphExpandedState, GraphItem, GraphViewModel, ScmGraphData, UseScmGraphDataOptions } from './types';

/** 每页提交数（滚动到底自动续页） */
const PAGE_SIZE = 20;
/** 上游差异单次读取上限 */
const RANGE_LIMIT = 50;
/** 仓库变更事件名（git 写操作成功后派发） */
const REPOSITORY_CHANGED_EVENT = 'yuna:scm-repository-changed';
/** 仓库变更事件合并窗口（毫秒） */
const REPOSITORY_CHANGED_DEBOUNCE_MS = 120;

/** 空展开态（未展开提交） */
const EMPTY_EXPANDED: GraphExpandedState = { hash: null, files: [], loading: false };

/** SCM Graph 数据 hook */
export function useScmGraphData({
	shell,
	rootKey,
	active = true,
	refFilter = '',
	showIncoming = true,
	showOutgoing = true,
}: UseScmGraphDataOptions): ScmGraphData {
	// 已加载提交行
	const [items, setItems] = useState<GraphItem[]>([]);
	// 首页加载态
	const [loading, setLoading] = useState(false);
	// 续页加载态
	const [loadingMore, setLoadingMore] = useState(false);
	// 是否还有下一页
	const [hasMore, setHasMore] = useState(true);
	// 加载错误
	const [error, setError] = useState<string | null>(null);
	// 展开提交详情
	const [expanded, setExpanded] = useState<GraphExpandedState>(EMPTY_EXPANDED);
	// 分页增量布局状态
	const layoutStateRef = useRef<GraphLayoutState>(EMPTY_GRAPH_STATE);
	// 当前页序号
	const pageRef = useRef(0);
	// 请求代际计数（重置视图即自增）
	const genRef = useRef(0);
	// 重置期间待补拉标记
	const pendingResetRef = useRef(false);
	// 加载防重入标记
	const loadingRef = useRef(false);
	// 待推送提交 hash 集合（续页沿用首页结果）
	const outgoingRef = useRef<ReadonlySet<string>>(new Set());
	// 提交详情请求竞态守卫
	const detailReqRef = useRef<string | null>(null);
	// 最新 loadPage 引用（迟到响应补偿取最新闭包）
	const loadPageRef = useRef<(page: number) => Promise<void>>(async () => {});
	// 仓库变更事件合并定时器
	const repositoryChangedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 拉取一页提交并增量续算布局（迟到响应整包丢弃） */
	const loadPage = useCallback(
		async (page: number) => {
			if (!shell || loadingRef.current) {
				return;
			}
			loadingRef.current = true;
			if (page === 0) {
				setLoading(true);
			} else {
				setLoadingMore(true);
			}
			setError(null);
			const gen = genRef.current;
			let needsReload = false;
			try {
				// 首页且无引用过滤时才读取上游差异
				const isFirstPage = page === 0 && !refFilter;
				const wantsRange = isFirstPage && (showIncoming || showOutgoing);
				const [graphRaw, rangeRaw] = await Promise.all([
					shell.invoke('git:logGraph', PAGE_SIZE, page * PAGE_SIZE, refFilter, rootKey),
					wantsRange ? shell.invoke('git:logRange', RANGE_LIMIT, rootKey) : Promise.resolve(null),
				]);
				// 代际失配：旧布局已作废，丢弃迟到响应并按需补拉首页
				if (gen !== genRef.current) {
					if (pendingResetRef.current) {
						pendingResetRef.current = false;
						needsReload = true;
					}
					return;
				}
				const graph = (graphRaw ?? {}) as LogGraphResponse;
				const graphError = readResponseError(graphRaw);
				if (graphError) {
					setError(graphError);
					if (page === 0) {
						setItems([]);
						setHasMore(false);
					}
					return;
				}
				const list = Array.isArray(graph.commits) ? graph.commits : [];
				const incomingCommits = isFirstPage && showIncoming ? buildIncomingCommits(readRangeList(rangeRaw, 'incoming')) : [];
				const outgoingHashes = isFirstPage && showOutgoing ? readOutgoingHashes(rangeRaw) : outgoingRef.current;
				if (isFirstPage) {
					outgoingRef.current = outgoingHashes;
				}
				const headList = [...incomingCommits, ...list];
				const baseState = isFirstPage ? EMPTY_GRAPH_STATE : layoutStateRef.current;
				const { rows, state } = layoutGraph(headList, baseState);
				layoutStateRef.current = state;
				pageRef.current = page;
				const nextItems: GraphItem[] = headList.map((commit, index) => ({
					commit,
					row: rows[index]!,
					incoming: index < incomingCommits.length,
					outgoing: index >= incomingCommits.length && outgoingHashes.has(commit.hash),
				}));
				setItems((prev) => (page === 0 ? nextItems : [...prev, ...nextItems]));
				setHasMore(list.length >= PAGE_SIZE);
			} catch {
				if (gen !== genRef.current) {
					return;
				}
				setError('scm.errAction');
				if (page === 0) {
					setItems([]);
					setHasMore(false);
				}
			} finally {
				loadingRef.current = false;
				setLoading(false);
				setLoadingMore(false);
				// 补拉在防重入标记释放后发起
				if (needsReload) {
					void loadPageRef.current(0);
				}
			}
		},
		[shell, rootKey, refFilter, showIncoming, showOutgoing],
	);

	// 同步最新分页回调（副作用在重置前更新）
	useEffect(() => {
		loadPageRef.current = loadPage;
	}, [loadPage]);

	/** 清空分页与详情状态（新一轮加载前重置） */
	const resetData = useCallback(() => {
		genRef.current += 1;
		layoutStateRef.current = EMPTY_GRAPH_STATE;
		pageRef.current = 0;
		outgoingRef.current = new Set();
		detailReqRef.current = null;
		setItems([]);
		setHasMore(true);
		setError(null);
		setExpanded(EMPTY_EXPANDED);
	}, []);

	// 挂载 / 换根 / 换过滤 / 切开关 / 视图可见性变化：重置并加载首页
	useEffect(() => {
		loadPageRef.current = loadPage;
		resetData();
		if (!active) {
			return;
		}
		// 有在途请求时防重入会跳过本次拉取：置位待补拉标记
		if (loadingRef.current) {
			pendingResetRef.current = true;
			return;
		}
		pendingResetRef.current = false;
		void loadPage(0);
	}, [active, loadPage, resetData]);

	/** 重新加载首页（保留最新分页闭包） */
	const refresh = useCallback(async () => {
		loadPageRef.current = loadPage;
		resetData();
		if (!shell || !active) {
			return;
		}
		if (loadingRef.current) {
			pendingResetRef.current = true;
			return;
		}
		pendingResetRef.current = false;
		await loadPage(0);
	}, [shell, active, loadPage, resetData]);

	// 最新 refresh 引用（事件监听避免因回调身份变化重订阅）
	const refreshRef = useRef(refresh);

	// 同步最新 refresh 回调
	useEffect(() => {
		refreshRef.current = refresh;
	}, [refresh]);

	// 监听仓库变更事件：可见且根匹配时合并刷新，写操作序列不重叠加载
	useEffect(() => {
		if (!active) {
			return undefined;
		}
		/** 事件处理器：跳过其他根的事件并推迟刷新 */
		const handleRepositoryChanged = (event: Event): void => {
			const detail = (event as CustomEvent<{ rootKey?: string } | undefined>).detail;
			const eventRootKey = detail?.rootKey;
			if (eventRootKey && eventRootKey !== rootKey) {
				return;
			}
			if (repositoryChangedTimerRef.current !== null) {
				clearTimeout(repositoryChangedTimerRef.current);
			}
			repositoryChangedTimerRef.current = setTimeout(() => {
				repositoryChangedTimerRef.current = null;
				void refreshRef.current();
			}, REPOSITORY_CHANGED_DEBOUNCE_MS);
		};
		window.addEventListener(REPOSITORY_CHANGED_EVENT, handleRepositoryChanged);
		return () => {
			window.removeEventListener(REPOSITORY_CHANGED_EVENT, handleRepositoryChanged);
			if (repositoryChangedTimerRef.current !== null) {
				clearTimeout(repositoryChangedTimerRef.current);
				repositoryChangedTimerRef.current = null;
			}
		};
	}, [active, rootKey]);

	/** 加载下一页（滚动触底调用） */
	const loadMore = useCallback(async () => {
		if (!hasMore || loadingRef.current) {
			return;
		}
		await loadPage(pageRef.current + 1);
	}, [hasMore, loadPage]);

	/** 展开 / 收起提交变更文件（同一时刻仅展开一个提交） */
	const toggleCommit = useCallback(
		async (hash: string) => {
			if (expanded.hash === hash) {
				detailReqRef.current = null;
				setExpanded(EMPTY_EXPANDED);
				return;
			}
			setExpanded({ hash, files: [], loading: true });
			if (!shell) {
				setExpanded({ hash, files: [], loading: false });
				return;
			}
			detailReqRef.current = hash;
			try {
				const raw = await shell.invoke('git:showCommit', hash, rootKey);
				if (detailReqRef.current !== hash) {
					return;
				}
				const response = (raw ?? {}) as ShowCommitResponse;
				const detailError = readResponseError(raw);
				if (detailError) {
					setExpanded({ hash, files: [], loading: false });
					setError(detailError);
					return;
				}
				setExpanded({ hash, files: Array.isArray(response.files) ? response.files : [], loading: false });
			} catch {
				if (detailReqRef.current !== hash) {
					return;
				}
				setExpanded({ hash, files: [], loading: false });
				setError('scm.errAction');
			}
		},
		[expanded.hash, shell, rootKey],
	);

	// 已加载历史引用集合
	const refs = useMemo(() => collectRefs(items), [items]);
	// 对外视图模型
	const viewModel = useMemo<GraphViewModel>(
		() => ({ items, refs, loading, loadingMore, hasMore, error }),
		[items, refs, loading, loadingMore, hasMore, error],
	);

	return { viewModel, expanded, refresh, loadMore, toggleCommit };
}
