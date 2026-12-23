/**
 * ScmTimelineView — 单文件历史视图：文件头、提交列表与提交上下文菜单。
 *
 * 数据由 useScmTimelineData 提供；行点击打开提交级差异浮层，
 * 右键菜单提供打开差异 / 与当前版本比较 / 复制提交 ID 与消息。
 */

import { useCallback, useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../../i18n';
import { ScmContextMenu } from '../../ScmContextMenu';
import { ScmDiffTextModal } from '../compare/ScmDiffTextModal';
import { formatAbsoluteTime, formatRelativeTime } from '../graph/graphTime';
import { useScmTimelineData } from './useScmTimelineData';
import { useScmTimelineCompare } from './useScmTimelineCompare';
import { buildTimelineMenuItems } from './timelineMenu';
import type { TimelineShell } from './types';

/** 视图属性 */
export type ScmTimelineViewProps = {
	/** shell 调用入口 */
	shell: TimelineShell | undefined;
	/** 目标仓库根（main / 参考根 rootKey） */
	rootKey: string;
	/** 目标文件（工作区相对路径） */
	rel: string;
	/** 视图可见（隐藏时不请求） */
	active?: boolean;
	/** 关闭视图 */
	onClose(): void;
	/** 打开提交级多文件差异 */
	onOpenCommitDiff(hash: string, rootKey: string): void;
	/** 错误提示 */
	onError(message: string): void;
};

/** ISO 时间 → unix 秒（无效时间回落 0） */
function isoToUnixSeconds(date: string): number {
	const ts = new Date(date).getTime();
	return Number.isFinite(ts) ? Math.floor(ts / 1000) : 0;
}

/** 提交短 ID（7 位） */
function shortHash(hash: string): string {
	return hash.slice(0, 7);
}

/** SCM 文件历史视图 */
export function ScmTimelineView({
	shell,
	rootKey,
	rel,
	active = true,
	onClose,
	onOpenCommitDiff,
	onError,
}: ScmTimelineViewProps) {
	const { t } = useI18n();
	const { commits, loading, loadingMore, hasMore, error, loadMore } = useScmTimelineData({
		shell,
		rootKey,
		rel,
		active,
	});
	// 与当前版本比较弹窗（只读差异）
	const compare = useScmTimelineCompare({ shell, rootKey, rel, t });
	// 提交右键菜单锚点（null = 收起）
	const [menu, setMenu] = useState<{ x: number; y: number; hash: string } | null>(null);

	// 加载错误统一上报
	useEffect(() => {
		if (error) {
			onError(t(error));
		}
	}, [error, onError, t]);

	/** 文件名（路径最后一段） */
	const fileName = useMemo(() => rel.replace(/\\/g, '/').split('/').pop() ?? rel, [rel]);
	/** 文件目录（无目录回落根占位） */
	const fileDir = useMemo(() => {
		const norm = rel.replace(/\\/g, '/');
		const index = norm.lastIndexOf('/');
		return index < 0 ? '.' : norm.slice(0, index);
	}, [rel]);

	/** 点击提交行：打开提交级多文件差异 */
	const handleRowClick = useCallback(
		(hash: string) => {
			onOpenCommitDiff(hash, rootKey);
		},
		[onOpenCommitDiff, rootKey],
	);

	/** 打开提交右键菜单 */
	const openMenu = useCallback((event: ReactMouseEvent, hash: string) => {
		event.preventDefault();
		event.stopPropagation();
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		setMenu({ x: rect.left, y: rect.bottom + 2, hash });
	}, []);

	/** 关闭右键菜单 */
	const closeMenu = useCallback(() => setMenu(null), []);

	/** 与当前版本比较：打开只读差异弹窗 */
	const handleCompareWithHead = useCallback(
		(hash: string) => {
			compare.openCompare(hash);
		},
		[compare],
	);

	/** 复制文本（剪贴板通道） */
	const handleCopy = useCallback(
		(text: string) => {
			void shell?.invoke('clipboard:writeText', text);
		},
		[shell],
	);

	/** 菜单项（按目标提交生成） */
	const menuItems = useMemo(() => {
		const commit = menu ? commits.find((entry) => entry.hash === menu.hash) : undefined;
		if (!commit) {
			return [];
		}
		return buildTimelineMenuItems({
			t,
			commit,
			onOpenCommitDiff: (hash) => handleRowClick(hash),
			onCompareWithHead: handleCompareWithHead,
			onCopy: handleCopy,
		});
	}, [menu, commits, t, handleRowClick, handleCompareWithHead, handleCopy]);

	/** 滚动触底：追加加载更早提交 */
	const handleScroll = useCallback(
		(event: ReactMouseEvent<HTMLDivElement>) => {
			const el = event.currentTarget;
			if (el.scrollTop + el.clientHeight >= el.scrollHeight - 40) {
				void loadMore();
			}
		},
		[loadMore],
	);

	return (
		<div className="ref-scm-timeline" data-testid="scm-timeline-view">
			{/* 文件头：文件名 + 目录 + 关闭按钮 */}
			<div className="ref-scm-timeline-head">
				<span className="ref-scm-timeline-file" title={rel}>
					{fileName}
				</span>
				<span className="ref-scm-timeline-dir">{fileDir}</span>
				<button type="button" className="ref-scm-timeline-close" title={t('common.close')} onClick={onClose}>
					✕
				</button>
			</div>
			<div className="ref-scm-timeline-scroll" onScroll={handleScroll}>
				{loading ? <div className="ref-scm-gv-loading">{t('common.loading')}</div> : null}
				{!loading && commits.length === 0 && !error ? (
					<div className="ref-scm-gv-empty">{t('scm.timeline.empty')}</div>
				) : null}
				{commits.map((commit) => (
					<div
						key={commit.hash}
						className="ref-scm-gv-row"
						role="button"
						tabIndex={0}
						onClick={() => handleRowClick(commit.hash)}
						onKeyDown={(e) => {
							// 键盘可达：Enter / Space 等价点击
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								handleRowClick(commit.hash);
							}
						}}
						onContextMenu={(e) => openMenu(e, commit.hash)}
					>
						<span className="ref-scm-timeline-hash" title={commit.hash}>
							{shortHash(commit.hash)}
						</span>
						<span className="ref-scm-gv-subject">{commit.subject}</span>
						<span className="ref-scm-gv-author">{commit.author}</span>
						<span className="ref-scm-gv-date" title={formatAbsoluteTime(isoToUnixSeconds(commit.date))}>
							{formatRelativeTime(isoToUnixSeconds(commit.date), t)}
						</span>
					</div>
				))}
				{loadingMore ? <div className="ref-scm-gv-loading">{t('common.loading')}</div> : null}
				{!loading && !hasMore && commits.length > 0 ? (
					<div className="ref-scm-timeline-end">{t('scm.timeline.reachedEnd')}</div>
				) : null}
			</div>
			{menu ? <ScmContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={closeMenu} /> : null}
			{/* 与当前版本比较：只读差异弹窗 */}
			<ScmDiffTextModal {...compare.modal} />
		</div>
	);
}
