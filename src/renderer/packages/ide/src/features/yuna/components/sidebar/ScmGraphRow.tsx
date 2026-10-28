/**
 * ScmGraphRow — 提交图单行渲染（泳道 + 主题 + 作者 + 引用徽章 + 悬停信息）。
 *
 * 行结构与源码管理视图的提交行一致：泳道图 → 提交主题 → 作者（次级文本）→
 * 引用徽章（泳道配色）→ 行内操作入口；悬停展示提交详情面板。
 */
import { memo, useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { ScmGraphLane, graphColorVar } from './ScmGraphLane';
import { ScmGraphHover } from './ScmGraphHover';
import { useI18n } from '../../i18n';
import type { GraphRowModel } from '../../utils/scmGraphLayout';
import type { GraphCommit } from '../../types/scmGraph';

/** 同步徽标：incoming=待拉取（远端独有行）/ outgoing=待推送（本地领先提交行） */
export type GraphSyncBadge = 'incoming' | 'outgoing';

type Props = {
	/** 目标提交 */
	commit: GraphCommit;
	/** 该行泳道视图模型 */
	row: GraphRowModel;
	/** 是否已展开变更文件 */
	expanded: boolean;
	/** 点击行（展开/收起变更文件） */
	onToggle: (hash: string) => void;
	/** 右键菜单（提交级动作） */
	onOpenMenu: (e: ReactMouseEvent, hash: string) => void;
	/** 上游同步徽标（缺省不展示） */
	syncBadge?: GraphSyncBadge;
};

/** 悬停关闭延迟（ms）：给鼠标移入悬停面板留出桥接窗口 */
const HOVER_CLOSE_DELAY = 160;

/** 引用类型 → 徽章修饰类（着色语义区分分支/远端/标签） */
function refBadgeClass(kind: string): string {
	return `ref-scm-graph-ref--${kind}`;
}

/** 提交行组件 */
export const ScmGraphRow = memo(function ScmGraphRow({ commit, row, expanded, onToggle, onOpenMenu, syncBadge }: Props) {
	const { t } = useI18n();
	// 悬停信息面板锚点（视口矩形）
	const [hoverRect, setHoverRect] = useState<DOMRect | null>(null);
	// 悬停关闭计时器（行 → 面板移动桥接）
	const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	/** 取消挂起的关闭 */
	const cancelClose = useCallback(() => {
		if (closeTimer.current) {
			clearTimeout(closeTimer.current);
			closeTimer.current = null;
		}
	}, []);

	/** 延迟关闭悬停面板 */
	const scheduleClose = useCallback(() => {
		cancelClose();
		closeTimer.current = setTimeout(() => {
			setHoverRect(null);
			closeTimer.current = null;
		}, HOVER_CLOSE_DELAY);
	}, [cancelClose]);

	/** 鼠标移入行：展示悬停面板 */
	const handleMouseEnter = useCallback(
		(e: ReactMouseEvent<HTMLDivElement>) => {
			cancelClose();
			setHoverRect(e.currentTarget.getBoundingClientRect());
		},
		[cancelClose],
	);

	// 卸载时清理计时器
	useEffect(
		() => () => {
			if (closeTimer.current) {
				clearTimeout(closeTimer.current);
			}
		},
		[]
	);

	return (
		<div
			className={`ref-scm-graph-row ${expanded ? 'is-expanded' : ''} ${commit.isHead ? 'is-current' : ''}`}
			// info 键盘可达：Enter/Space 等价点击展开/收起（Space 阻止滚动默认行为）
			role="button"
			tabIndex={0}
			onClick={() => onToggle(commit.hash)}
			onKeyDown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					onToggle(commit.hash);
				}
			}}
			onContextMenu={(e) => {
				e.preventDefault();
				e.stopPropagation();
				onOpenMenu(e, commit.hash);
			}}
			onMouseEnter={handleMouseEnter}
			onMouseLeave={scheduleClose}
		>
			<ScmGraphLane row={row} />
			{/* info 上游同步徽标：多提交线语义提示待拉取（↓）/ 待推送（↑） */}
			{syncBadge ? (
				<span
					className={`ref-scm-graph-sync-badge ref-scm-graph-sync-badge--${syncBadge}`}
					title={t(syncBadge === 'incoming' ? 'scm.incoming' : 'scm.outgoing')}
				>
					{syncBadge === 'incoming' ? '↓' : '↑'}
				</span>
			) : null}
			<span className="ref-scm-graph-subject">{commit.subject}</span>
			{/* 作者作为次级文本（与提交行结构一致；日期在悬停面板展示） */}
			<span className="ref-scm-graph-author">{commit.author}</span>
			{/* 引用徽章：背景取泳道色，前景取面板底色 */}
			{commit.refs.map((ref) => (
				<span
					key={`${ref.kind}-${ref.name}`}
					className={`ref-scm-graph-ref ${refBadgeClass(ref.kind)}`}
					style={{ background: graphColorVar(row.colorSlot) }}
					title={ref.name}
				>
					{ref.name}
				</span>
			))}
			{/* 行内操作入口：打开提交级动作菜单 */}
			<button
				type="button"
				className="ref-scm-inline-btn ref-scm-graph-actions-btn"
				title={commit.subject}
				onClick={(e) => {
					e.stopPropagation();
					onOpenMenu(e, commit.hash);
				}}
			>
				⋯
			</button>
			{/* 悬停详情面板（fixed 定位，脱离虚拟列表的 transform 包含块） */}
			{hoverRect ? (
				<div
					className="ref-scm-graph-hover-anchor"
					onMouseEnter={cancelClose}
					onMouseLeave={scheduleClose}
				>
					<ScmGraphHover rect={hoverRect} commit={commit} colorSlot={row.colorSlot} />
				</div>
			) : null}
		</div>
	);
});
