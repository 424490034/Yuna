/**
 * ScmGraphRow — 提交图单行：泳道 SVG、上游徽标、主题、作者、日期与引用徽章。
 */

import { memo, useCallback, useMemo, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../../i18n';
import { buildGraphLaneGeometry } from '../../../../utils/scmGraphRender';
import { graphColorVar } from './graphColor';
import { formatAbsoluteTime, formatRelativeTime } from './graphTime';
import type { GraphItem } from './types';

type Props = {
	/** 单行视图模型 */
	item: GraphItem;
	/** 是否已展开变更文件 */
	expanded: boolean;
	/** 点击行（展开 / 收起） */
	onToggle(hash: string): void;
	/** 打开提交级上下文菜单 */
	onOpenMenu(event: ReactMouseEvent, hash: string): void;
	/** 悬停上报（画布级单实例面板） */
	onHover(hash: string, rect: DOMRect): void;
	/** 悬停离开上报 */
	onHoverEnd(): void;
};

/** 提交行组件 */
export const ScmGraphRow = memo(function ScmGraphRow({ item, expanded, onToggle, onOpenMenu, onHover, onHoverEnd }: Props) {
	const { t } = useI18n();
	const { commit, row } = item;
	// 泳道几何（行模型变化时重算）
	const geometry = useMemo(() => buildGraphLaneGeometry(row), [row]);
	// 相对时间文案
	const relativeTime = useMemo(() => formatRelativeTime(commit.date, t), [commit.date, t]);
	// 绝对时间（悬停标题）
	const absoluteTime = useMemo(() => formatAbsoluteTime(commit.date), [commit.date]);
	// 提交标题（去首尾空白）
	const subject = useMemo(() => commit.subject.trim(), [commit.subject]);

	/** 鼠标移入行：以行视口矩形上报悬停 */
	const handleMouseEnter = useCallback(
		(e: ReactMouseEvent<HTMLDivElement>) => {
			onHover(commit.hash, e.currentTarget.getBoundingClientRect());
		},
		[commit.hash, onHover],
	);

	/** 点击行内操作入口：以按钮位置打开提交菜单 */
	const handleMenuClick = useCallback(
		(e: ReactMouseEvent<HTMLButtonElement>) => {
			e.stopPropagation();
			onOpenMenu(e, commit.hash);
		},
		[commit.hash, onOpenMenu],
	);

	return (
		<div
			className={`ref-scm-gv-row ${expanded ? 'is-expanded' : ''} ${commit.isHead ? 'is-current' : ''}`}
			role="button"
			tabIndex={0}
			onClick={() => onToggle(commit.hash)}
			onKeyDown={(e) => {
				// 键盘可达：Enter / Space 等价点击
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
			<svg className="ref-scm-gv-lane" width={geometry.width} height={geometry.height} aria-hidden focusable="false">
				{geometry.paths.map((path, index) => (
					<path
						key={index}
						d={path.d}
						fill="none"
						stroke={graphColorVar(path.colorSlot)}
						strokeWidth={1}
						strokeLinecap="round"
					/>
				))}
				{geometry.circles.map((circle, index) => (
					<circle
						key={index}
						cx={circle.cx}
						cy={circle.cy}
						r={circle.r}
						fill={circle.fillSlot !== undefined ? graphColorVar(circle.fillSlot) : 'none'}
						stroke={circle.strokeSlot !== undefined ? graphColorVar(circle.strokeSlot) : 'none'}
						strokeWidth={circle.strokeWidth ?? 0}
						strokeDasharray={circle.dashed ? '4,2' : undefined}
					/>
				))}
			</svg>
			{/* 上游同步徽标：待拉取 ↓ / 待推送 ↑ */}
			{item.incoming || item.outgoing ? (
				<span
					className={`ref-scm-gv-badge ref-scm-gv-badge--${item.incoming ? 'incoming' : 'outgoing'}`}
					title={t(item.incoming ? 'scm.incoming' : 'scm.outgoing')}
				>
					{item.incoming ? '↓' : '↑'}
				</span>
			) : null}
			<span className="ref-scm-gv-subject">{subject}</span>
			{/* 当前 HEAD 徽标（优先于普通分支徽章展示） */}
			{commit.isHead ? <span className="ref-scm-gv-ref is-head">HEAD</span> : null}
			{commit.refs.map((ref) => (
				<span key={`${ref.kind}-${ref.name}`} className={`ref-scm-gv-ref is-${ref.kind}`} title={ref.name}>
					{ref.name}
				</span>
			))}
			<span className="ref-scm-gv-author">{commit.author}</span>
			<span className="ref-scm-gv-date" title={absoluteTime}>
				{relativeTime}
			</span>
			<button
				type="button"
				className="ref-scm-gv-actions"
				title={t('scm.openChanges')}
				onClick={handleMenuClick}
			>
				⋯
			</button>
		</div>
	);
});
