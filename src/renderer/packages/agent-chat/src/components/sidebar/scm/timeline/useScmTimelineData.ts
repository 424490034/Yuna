/**
 * useScmTimelineData — 单文件历史数据源：git:fileHistory 累计翻页与竞态防护。
 *
 * git:fileHistory 无 offset 参数，翻页按累计 limit 请求后截掉已有前缀；
 * 请求序号失配的迟到响应整包丢弃，避免换文件 / 刷新时出现串页。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ScmTimelineData, TimelineCommit, UseScmTimelineDataOptions } from './types';

/** 单页条数（首屏与追加翻页共用） */
const PAGE_SIZE = 50;
/** 仓库变更事件名（git 写操作成功后派发） */
const REPOSITORY_CHANGED_EVENT = 'yuna:scm-repository-changed';
/** 仓库变更事件合并窗口（毫秒） */
const REPOSITORY_CHANGED_DEBOUNCE_MS = 120;

/** git:fileHistory 响应形状（仅取本 hook 所需字段） */
interface FileHistoryResponse {
	ok?: boolean;
	commits?: TimelineCommit[];
	error?: string;
}

/** 归一化提交列表（坏数据剔除） */
function normalizeCommits(raw: unknown): TimelineCommit[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw.filter(
		(entry): entry is TimelineCommit =>
			typeof entry === 'object' &&
			entry !== null &&
			typeof (entry as TimelineCommit).hash === 'string' &&
			(entry as TimelineCommit).hash.length > 0,
	);
}

/** 单文件历史数据 hook */
export function useScmTimelineData({ shell, rootKey, rel, active = true }: UseScmTimelineDataOptions): ScmTimelineData {
	// 已加载提交列表
	const [commits, setCommits] = useState<TimelineCommit[]>([]);
	// 首屏加载中
	const [loading, setLoading] = useState(false);
	// 追加加载中
	const [loadingMore, setLoadingMore] = useState(false);
	// 是否还有更早提交
	const [hasMore, setHasMore] = useState(true);
	// 加载错误（i18n key）
	const [error, setError] = useState<string | null>(null);
	// 已加载条数（下一次累计 limit）
	const loadedRef = useRef(0);
	// 请求序号（重置即自增，迟到响应按序号丢弃）
	const seqRef = useRef(0);
	// 加载防重入标记
	const loadingRef = useRef(false);

	/** 拉取一页提交（page 0 = 首屏重置；其余按累计 limit 追加） */
	const loadPage = useCallback(
		async (page: number) => {
			if (!shell || !rel || loadingRef.current) {
				return;
			}
			loadingRef.current = true;
			const seq = ++seqRef.current;
			if (page === 0) {
				loadedRef.current = 0;
				setLoading(true);
			} else {
				setLoadingMore(true);
			}
			setError(null);
			try {
				const limit = page === 0 ? PAGE_SIZE : loadedRef.current + PAGE_SIZE;
				const resp = (await shell.invoke('git:fileHistory', { rel, limit }, rootKey)) as FileHistoryResponse;
				// 序号失配：已被更新请求取代，丢弃本次响应
				if (seq !== seqRef.current) {
					return;
				}
				if (resp?.ok !== true) {
					setError(resp?.error || 'scm.errAction');
					if (page === 0) {
						setCommits([]);
						setHasMore(false);
					}
					return;
				}
				const list = normalizeCommits(resp.commits);
				if (page === 0) {
					setCommits(list);
					loadedRef.current = list.length;
				} else {
					// 累计翻页：截掉已有前缀后追加
					const appended = list.slice(loadedRef.current);
					setCommits((prev) => [...prev, ...appended]);
					loadedRef.current = list.length;
				}
				setHasMore(list.length >= limit);
			} catch {
				if (seq !== seqRef.current) {
					return;
				}
				setError('scm.errAction');
				if (page === 0) {
					setCommits([]);
					setHasMore(false);
				}
			} finally {
				// 仅丢弃本次序号的 loading 状态（防旧请求关闭新请求的 loading）
				if (seq === seqRef.current) {
					loadingRef.current = false;
					setLoading(false);
					setLoadingMore(false);
				}
			}
		},
		[shell, rel, rootKey],
	);

	// 最新 loadPage 引用（事件监听避免因回调身份变化重订阅）
	const loadPageRef = useRef(loadPage);

	// 同步最新 loadPage 回调
	useEffect(() => {
		loadPageRef.current = loadPage;
	}, [loadPage]);

	// 挂载 / 换文件 / 换根 / 可见性变化：重置并加载首页
	useEffect(() => {
		if (!active || !rel) {
			setCommits([]);
			setHasMore(true);
			setError(null);
			return;
		}
		seqRef.current += 1;
		loadingRef.current = false;
		void loadPage(0);
	}, [active, rel, rootKey, loadPage]);

	/** 重置并重新加载首页 */
	const refresh = useCallback(async () => {
		seqRef.current += 1;
		loadingRef.current = false;
		await loadPage(0);
	}, [loadPage]);

	/** 加载更早提交（滚动触底调用） */
	const loadMore = useCallback(async () => {
		if (!hasMore || loadingRef.current || loading) {
			return;
		}
		await loadPage(1);
	}, [hasMore, loading, loadPage]);

	// 监听仓库变更事件：可见且根匹配时合并刷新
	useEffect(() => {
		if (!active || !rel) {
			return undefined;
		}
		// 事件合并定时器
		let timer: ReturnType<typeof setTimeout> | null = null;
		/** 事件处理器：跳过其他根的事件并推迟刷新 */
		const handleRepositoryChanged = (event: Event): void => {
			const detail = (event as CustomEvent<{ rootKey?: string } | undefined>).detail;
			const eventRootKey = detail?.rootKey;
			if (eventRootKey && eventRootKey !== rootKey) {
				return;
			}
			if (timer !== null) {
				clearTimeout(timer);
			}
			timer = setTimeout(() => {
				timer = null;
				void refresh();
			}, REPOSITORY_CHANGED_DEBOUNCE_MS);
		};
		window.addEventListener(REPOSITORY_CHANGED_EVENT, handleRepositoryChanged);
		return () => {
			window.removeEventListener(REPOSITORY_CHANGED_EVENT, handleRepositoryChanged);
			if (timer !== null) {
				clearTimeout(timer);
			}
		};
	}, [active, rel, rootKey, refresh]);

	return { commits, loading, loadingMore, hasMore, error, refresh, loadMore };
}
