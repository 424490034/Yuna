/**
 * ScmGraphHover — 提交行悬停信息卡：作者、时间、完整消息、统计与引用。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../../i18n';
import { formatAbsoluteTime, formatRelativeTime } from './graphTime';
import type { GraphCommit } from '../../../../types/scmGraph';

/** 面板与锚点间距（px） */
const OFFSET = 8;
/** 视口安全边距（px） */
const VIEWPORT_MARGIN = 8;
/** 面板预估宽度（px，实际宽度由 CSS 约束） */
const ESTIMATED_WIDTH = 380;

type Props = {
	/** 锚点视口矩形 */
	rect: DOMRect;
	/** 目标提交 */
	commit: GraphCommit;
};

/** 正文紧凑化：去首尾空行并折叠连续空行 */
function compactBody(body: string): string {
	return body
		.replace(/\r/g, '')
		.split('\n')
		.reduce<string[]>((lines, line) => {
			const isBlank = line.trim() === '';
			// 仅在非空行之间保留一个空行
			if (isBlank && (lines.length === 0 || lines[lines.length - 1] === '')) {
				return lines;
			}
			lines.push(isBlank ? '' : line);
			return lines;
		}, [])
		.join('\n')
		.replace(/\n+$/, '');
}

/** 提交悬停信息卡（portal 到 body，脱离虚拟列表 transform 包含块） */
export function ScmGraphHover({ rect, commit }: Props) {
	const { t } = useI18n();
	const panelRef = useRef<HTMLDivElement>(null);
	// 视口钳制后的定位（null = 尚未测量）
	const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
	// 相对时间文案
	const relativeTime = useMemo(() => formatRelativeTime(commit.date, t), [commit.date, t]);
	// 绝对时间（悬停标题）
	const absoluteTime = useMemo(() => formatAbsoluteTime(commit.date), [commit.date]);
	// 完整消息（标题 + 紧凑正文）
	const message = useMemo(() => {
		const body = compactBody(commit.body);
		return body ? `${commit.subject.trim()}\n\n${body}` : commit.subject.trim();
	}, [commit.body, commit.subject]);
	// 变更统计
	const stats = commit.statistics;

	// 挂载后按实际尺寸钳制到视口内（右侧放不下翻左侧，下方放不下翻上方并限制高度）
	useEffect(() => {
		const el = panelRef.current;
		if (!el) {
			return;
		}
		const width = el.offsetWidth || ESTIMATED_WIDTH;
		const height = el.offsetHeight || 120;
		let left = rect.right + OFFSET;
		if (left + width > window.innerWidth - VIEWPORT_MARGIN) {
			left = rect.left - width - OFFSET;
		}
		left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - width - VIEWPORT_MARGIN));
		// 下方可用空间不足且上方更宽裕时，卡片翻到锚点上方
		const spaceBelow = window.innerHeight - VIEWPORT_MARGIN - rect.top;
		const spaceAbove = rect.top - OFFSET - VIEWPORT_MARGIN;
		const placeAbove = spaceBelow < height && spaceAbove > spaceBelow;
		const top = Math.max(VIEWPORT_MARGIN, placeAbove ? rect.top - Math.min(height, spaceAbove) - OFFSET : rect.top);
		// 卡片高度不超过其所在方向的实际可用空间，避免越过软件底部
		const maxHeight = Math.max(120, Math.min(height, placeAbove ? spaceAbove : spaceBelow));
		setPos({ left, top, maxHeight });
	}, [rect]);

	return createPortal(
		<div
			ref={panelRef}
			className="ref-scm-gv-hover"
			role="tooltip"
			// 定位样式仅承载视口钳制后的 left/top 与最大高度（尺寸与外观全部由 CSS 类承载）
			style={{
				left: pos?.left ?? rect.right + OFFSET,
				top: pos?.top ?? rect.top,
				maxHeight: pos?.maxHeight,
				visibility: pos ? 'visible' : 'hidden',
			}}
		>
			<div className="ref-scm-gv-hover-meta">
				<span className="ref-scm-gv-hover-author">{commit.author}</span>
				<span className="ref-scm-gv-hover-date" title={absoluteTime}>
					{relativeTime}
				</span>
			</div>
			<div className="ref-scm-gv-hover-message">{message}</div>
			{stats ? (
				<div className="ref-scm-gv-hover-stats">
					<span>{t('scm.graph.filesChanged', { count: stats.files })}</span>
					{stats.insertions > 0 ? <span className="ref-scm-gv-hover-additions">+{stats.insertions}</span> : null}
					{stats.deletions > 0 ? <span className="ref-scm-gv-hover-deletions">-{stats.deletions}</span> : null}
				</div>
			) : null}
			{commit.isHead || commit.refs.length > 0 ? (
				<div className="ref-scm-gv-hover-refs">
					{commit.isHead ? <span className="ref-scm-gv-ref is-head">HEAD</span> : null}
					{commit.refs.map((ref) => (
						<span key={`${ref.kind}-${ref.name}`} className={`ref-scm-gv-ref is-${ref.kind}`} title={ref.name}>
							{ref.name}
						</span>
					))}
				</div>
			) : null}
		</div>,
		document.body,
	);
}
