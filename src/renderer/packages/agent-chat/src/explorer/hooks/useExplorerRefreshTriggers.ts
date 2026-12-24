/**
 * useExplorerRefreshTriggers — 已加载目录重拉触发：
 * 排序切换（补拉 mtime）、files.exclude/打开文件集合/.gitignore 开关变化时刷新。
 */

import { useEffect, useRef } from 'react';
import type { ExplorerSortOrder } from '../explorerSort';

/** hook 参数 */
export type UseExplorerRefreshTriggersParams = {
	/** 同级排序模式 */
	sortOrder?: ExplorerSortOrder;
	/** 自定义隐藏 glob（files.exclude） */
	filesExcludePatterns?: string[];
	/** 打开文件相对路径（按根） */
	visibleRelsByRoot?: Record<string, string[]>;
	/** .gitignore 置灰标记开关 */
	markGitIgnored?: boolean;
	/** 手动刷新 */
	refresh: () => void;
};

/**
 * 参数变化重拉触发 hook。
 * @param p 排序/过滤/置灰配置与刷新回调
 */
export function useExplorerRefreshTriggers(p: UseExplorerRefreshTriggersParams): void {
	const { sortOrder, filesExcludePatterns, visibleRelsByRoot, markGitIgnored, refresh } = p;
	/** 排序模式上次消费值（切换到 modified 时补拉 mtime） */
	const lastSortOrderRef = useRef(sortOrder);
	/** files.exclude 上次消费签名（变化时重拉已加载目录） */
	const lastExcludeSigRef = useRef(JSON.stringify(filesExcludePatterns ?? []));
	/** 打开文件集合上次消费签名（files.exclude 豁免变化时重拉） */
	const lastVisibleSigRef = useRef(JSON.stringify(visibleRelsByRoot ?? {}));
	/** .gitignore 置灰开关上次消费值（切换时重拉已加载目录） */
	const lastMarkGitIgnoredRef = useRef(markGitIgnored !== false);

	// 排序模式切换：切到 modified 时补拉已加载目录的 mtime 元数据（其余模式不读元数据）
	useEffect(() => {
		if (lastSortOrderRef.current === sortOrder) {
			return;
		}
		lastSortOrderRef.current = sortOrder;
		if (sortOrder === 'modified') {
			refresh();
		}
	}, [sortOrder, refresh]);

	// files.exclude 变化：重拉已加载目录（隐藏项立即生效）
	useEffect(() => {
		const sig = JSON.stringify(filesExcludePatterns ?? []);
		if (sig === lastExcludeSigRef.current) {
			return;
		}
		lastExcludeSigRef.current = sig;
		refresh();
	}, [filesExcludePatterns, refresh]);

	// 打开文件集合变化：仅在存在 files.exclude 自定义规则时重拉（无规则时可见集合不参与目录过滤）
	useEffect(() => {
		const sig = JSON.stringify(visibleRelsByRoot ?? {});
		if (sig === lastVisibleSigRef.current) {
			return;
		}
		lastVisibleSigRef.current = sig;
		if ((filesExcludePatterns?.length ?? 0) === 0) {
			return;
		}
		refresh();
	}, [visibleRelsByRoot, filesExcludePatterns, refresh]);

	// .gitignore 置灰开关变化：重拉已加载目录（ignored 标记请求立即生效）
	useEffect(() => {
		const next = markGitIgnored !== false;
		if (next === lastMarkGitIgnoredRef.current) {
			return;
		}
		lastMarkGitIgnoredRef.current = next;
		refresh();
	}, [markGitIgnored, refresh]);
}
