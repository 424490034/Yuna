/**
 * ScmGraphRow — 提交图单行渲染（泳道 + 主题 + 作者 + 引用徽章 + 悬停上报）。
 *
 * 行结构与源码管理视图的提交行一致：泳道图 → 提交主题 → 作者（次级文本）→
 * 引用徽章（泳道配色）→ 行内操作入口；悬停仅上报表坐标与提交，面板由画布级单实例渲染。
 */
import { memo, useCallback, type MouseEvent as ReactMouseEvent } from 'react';
import { ScmGraphLane, graphColorVar } from './ScmGraphLane';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { GraphRowModel } from '../../../../../../agent-chat/src/utils/scmGraphLayout';
import type { GraphCommit } from '../../../../../../agent-chat/src/types/scmGraph';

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
	/** 悬停上报（画布级单实例面板；rect = 行视口矩形） */
	onHover: (hash: string, rect: DOMRect) => void;
	/** 悬停离开上报（画布延迟关闭） */
	onHoverEnd: () => void;
	/** 上游同步徽标（缺省不展示） */
	syncBadge?: GraphSyncBadge;
};

/** 引用类型 → 徽章修饰类（着色语义区分分支/远端/标签） */
function refBadgeClass(kind: string): string {
	return `ref-scm-graph-ref--${kind}`;
}

/** 提交行组件 */
export const ScmGraphRow = memo(function ScmGraphRow({ commit, row, expanded, onToggle, onOpenMenu, onHover, onHoverEnd, syncBadge }: Props) {
	const { t } = useI18n();

	/** 鼠标移入行：以行视口矩形上报悬停（画布级面板单实例渲染） */
	const handleMouseEnter = useCallback(
		(e: ReactMouseEvent<HTMLDivElement>) => {
			onHover(commit.hash, e.currentTarget.getBoundingClientRect());
		},
		[commit.hash, onHover],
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
			onMouseLeave={onHoverEnd}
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
		</div>
	);
});
