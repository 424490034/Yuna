/**
 * ScmGraphView — SCM Graph 历史视图：工具栏、虚拟化提交列表与提交上下文菜单。
 *
 * 数据与分页由 useScmGraphData 提供；行展开后经 ScmGraphFiles 展示变更文件，
 * 点击文件回传 (hash, rel) 由外部打开差异；所有写操作通过 props 回调交给外部接线。
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useI18n } from '../../../../i18n';
import { ScmContextMenu } from '../../ScmContextMenu';
import { buildGraphMenuItems } from './graphMenu';
import { ScmGraphFiles } from './ScmGraphFiles';
import { ScmGraphHover } from './ScmGraphHover';
import { ScmGraphRow } from './ScmGraphRow';
import { ScmGraphToolbar } from './ScmGraphToolbar';
import { useGraphHover } from './useGraphHover';
import { useScmGraphData } from './useScmGraphData';
import type { GraphCommit } from '../../../../types/scmGraph';
import type { GraphShell } from './types';

/** 虚拟滚动视口外缓冲行数 */
const OVERSCAN = 8;

/** Graph 视图属性（回调由外层 SCM 面板接线） */
export type ScmGraphViewProps = {
	/** shell 调用入口 */
	shell: GraphShell | undefined;
	/** 目标根（main / 参考根 rootKey） */
	rootKey: string;
	/** 视图可见（隐藏时不请求） */
	active?: boolean;
	/** 变更文件视图模式 */
	historyViewMode?: 'tree' | 'list';
	/** 签出提交（分离 HEAD） */
	onCheckoutCommit(hash: string): void;
	/** 从提交创建分支 */
	onCreateBranch(hash: string): void;
	/** 从提交创建标签 */
	onCreateTag(hash: string): void;
	/** 拣选提交 */
	onCherryPick(hash: string): void;
	/** 还原提交 */
	onRevert(hash: string): void;
	/** 复制文本（提交 ID / 提交消息） */
	onCopy(text: string): void;
	/** 比较两个引用 */
	onCompare(base: string, target: string): void;
	/** 打开提交变更（rels 为空表示尚未加载文件） */
	onOpenChanges(commit: GraphCommit, rels: string[]): void;
	/** 打开提交内单个文件差异 */
	onOpenFileChange(hash: string, rel: string): void;
	/** 抓取全部远端 */
	onFetchAll(): void;
	/** 刷新回调（外部联动） */
	onRefresh(): void;
	/** 错误提示 */
	onError(message: string): void;
};

/** SCM Graph 历史视图 */
export function ScmGraphView({
	shell,
	rootKey,
	active = true,
	historyViewMode = 'tree',
	onCheckoutCommit,
	onCreateBranch,
	onCreateTag,
	onCherryPick,
	onRevert,
	onCopy,
	onCompare,
	onOpenChanges,
	onOpenFileChange,
	onFetchAll,
	onRefresh,
	onError,
}: ScmGraphViewProps) {
	const { t } = useI18n();
	// 引用过滤（空 = 当前 HEAD）
	const [refFilter, setRefFilter] = useState('');
	// 上游开关
	const [showIncoming, setShowIncoming] = useState(true);
	const [showOutgoing, setShowOutgoing] = useState(true);
	const { viewModel, expanded, refresh, loadMore, toggleCommit } = useScmGraphData({
		shell,
		rootKey,
		active,
		refFilter,
		showIncoming,
		showOutgoing,
	});
	// 滚动容器
	const scrollRef = useRef<HTMLDivElement>(null);
	// 提交右键菜单
	const [menu, setMenu] = useState<{ x: number; y: number; hash: string } | null>(null);
	// 悬停卡生命周期
	const { hover, show: showHover, scheduleClose, cancelClose, close: closeHover } = useGraphHover();
	// 合并基查询进行中标记（防重复触发）
	const mergeBaseInFlight = useRef(false);

	/** 滚动：关闭悬停卡并按需续页 */
	const handleScroll = useCallback(() => {
		closeHover();
		const el = scrollRef.current;
		if (el && el.scrollTop + el.clientHeight >= el.scrollHeight - 40) {
			void loadMore();
		}
	}, [closeHover, loadMore]);

	/** 工具栏刷新：兼容外部联动与内部重载 */
	const handleRefresh = useCallback(() => {
		onRefresh();
		void refresh();
	}, [onRefresh, refresh]);

	// 加载错误统一上报
	useEffect(() => {
		if (viewModel.error) {
			onError(t(viewModel.error));
		}
	}, [viewModel.error, onError, t]);

	/** 打开提交右键菜单 */
	const openMenu = useCallback((e: ReactMouseEvent, hash: string) => {
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		setMenu({ x: rect.left, y: rect.bottom + 2, hash });
	}, []);

	/** 与合并基比较：解析合并基成功后打开引用比较，失败统一提示 */
	const handleCompareMergeBase = useCallback(
		async (hash: string) => {
			// inFlight 门：查询期间忽略重复触发
			if (!shell || mergeBaseInFlight.current) {
				return;
			}
			mergeBaseInFlight.current = true;
			try {
				const resp = (await shell.invoke('git:mergeBaseRef', { a: hash, b: '@{u}' }, rootKey)) as {
					ok: boolean;
					sha?: string;
				};
				if (resp.ok && resp.sha) {
					onCompare(hash, resp.sha);
				} else {
					onError(t('scm.graph.compareMergeBaseFailed'));
				}
			} catch {
				onError(t('scm.graph.compareMergeBaseFailed'));
			} finally {
				mergeBaseInFlight.current = false;
			}
		},
		[shell, rootKey, onCompare, onError, t],
	);

	// 虚拟滚动（仅渲染视口窗口行）
	const virtualizer = useVirtualizer({
		count: viewModel.items.length,
		getScrollElement: () => scrollRef.current,
		estimateSize: () => 24,
		overscan: OVERSCAN,
	});

	// 提交右键菜单项
	const menuItems = useMemo(
		() =>
			buildGraphMenuItems({
				menuHash: menu?.hash ?? null,
				items: viewModel.items,
				refs: viewModel.refs,
				expandedHash: expanded.hash,
				expandedFiles: expanded.files,
				t,
				onOpenChanges,
				onCheckoutCommit,
				onCreateBranch,
				onCreateTag,
				onCherryPick,
				onRevert,
				onCopy,
				onCompare,
				onCompareMergeBase: (hash: string) => void handleCompareMergeBase(hash),
			}),
		[
			menu,
			viewModel.items,
			viewModel.refs,
			expanded.hash,
			expanded.files,
			t,
			onOpenChanges,
			onCheckoutCommit,
			onCreateBranch,
			onCreateTag,
			onCherryPick,
			onRevert,
			onCopy,
			onCompare,
			handleCompareMergeBase,
		],
	);

	// 悬停对应的提交（虚拟行回收后不残留）
	const hoverItem = hover ? viewModel.items.find((entry) => entry.commit.hash === hover.hash) : undefined;

	return (
		<div className="ref-scm-gv">
			<ScmGraphToolbar
				refs={viewModel.refs}
				refFilter={refFilter}
				showIncoming={showIncoming}
				showOutgoing={showOutgoing}
				loading={viewModel.loading}
				onRefresh={handleRefresh}
				onFetchAll={onFetchAll}
				onSelectRef={setRefFilter}
				onToggleIncoming={() => setShowIncoming((value) => !value)}
				onToggleOutgoing={() => setShowOutgoing((value) => !value)}
			/>
			<div className="ref-scm-gv-scroll" ref={scrollRef} onScroll={handleScroll}>
				{viewModel.loading && viewModel.items.length === 0 ? (
					<div className="ref-scm-gv-loading">{t('common.loading')}</div>
				) : null}
				{!viewModel.loading && viewModel.items.length === 0 ? (
					<div className="ref-scm-gv-empty">{t('scm.graph.empty')}</div>
				) : null}
				{viewModel.items.length > 0 ? (
					// 虚拟列表需要行内定位（高度 + 绝对定位 + 位移），尺寸类外观仍由 CSS 承载
					<div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
						{virtualizer.getVirtualItems().map((virtualRow) => {
							const entry = viewModel.items[virtualRow.index];
							if (!entry) {
								return null;
							}
							const isExpanded = expanded.hash === entry.commit.hash;
							return (
								<div
									key={entry.commit.hash}
									data-index={virtualRow.index}
									ref={virtualizer.measureElement}
									style={{ transform: `translateY(${virtualRow.start}px)`, position: 'absolute', width: '100%' }}
								>
									<ScmGraphRow
										item={entry}
										expanded={isExpanded}
										onToggle={(hash) => void toggleCommit(hash)}
										onOpenMenu={openMenu}
										onHover={showHover}
										onHoverEnd={scheduleClose}
									/>
									{isExpanded ? (
										<div className="ref-scm-gv-detail">
											<div className="ref-scm-gv-detail-msg">
												{entry.commit.body ? `${entry.commit.subject}\n\n${entry.commit.body}` : entry.commit.subject}
											</div>
											<ScmGraphFiles
												hash={entry.commit.hash}
												files={expanded.files}
												loading={expanded.loading}
												mode={historyViewMode}
												onOpenFile={onOpenFileChange}
											/>
										</div>
									) : null}
								</div>
							);
						})}
					</div>
				) : null}
				{viewModel.loadingMore ? <div className="ref-scm-gv-loading">{t('common.loading')}</div> : null}
			</div>
			{/* 画布级悬停单实例：行只上报事件，面板统一在此渲染 */}
			{hover && hoverItem ? (
				<div className="ref-scm-gv-hover-anchor" onMouseEnter={cancelClose} onMouseLeave={scheduleClose}>
					<ScmGraphHover rect={hover.rect} commit={hoverItem.commit} />
				</div>
			) : null}
			{menu ? <ScmContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} /> : null}
		</div>
	);
}
