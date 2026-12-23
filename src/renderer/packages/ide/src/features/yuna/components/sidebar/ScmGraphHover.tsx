/**
 * ScmGraphHover — 提交行悬停信息面板。
 *
 * 展示内容：作者与时间 → 提交消息（标题 + 正文）→
 * 变更统计（文件数 / 新增 / 删除）→ 引用徽章（泳道配色）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import type { TFunction } from '../../../../../../agent-chat/src/i18n/types';
import { graphColorVar } from './ScmGraphLane';
import type { GraphCommit } from '../../../../../../agent-chat/src/types/scmGraph';

/** 面板与锚点间距（px） */
const OFFSET = 8;
/** 视口安全边距（px） */
const VIEWPORT_MARGIN = 8;
/** 面板最大宽度（px） */
const MAX_WIDTH = 420;

type Props = {
	/** 锚点视口矩形 */
	rect: DOMRect;
	/** 目标提交 */
	commit: GraphCommit;
	/** 徽章配色槽位（泳道色） */
	colorSlot: number;
};

/** 绝对日期时间（本地化） */
function formatDate(ts: number): string {
	if (!ts) {
		return '';
	}
	return new Date(ts * 1000).toLocaleString();
}

/** 相对时间描述（分钟/小时/天前，超出 30 天回落到绝对日期） */
function formatRelativeTime(ts: number, t: TFunction): string {
	if (!ts) {
		return '';
	}
	const diff = Date.now() - ts * 1000;
	const minute = 60_000;
	const hour = 60 * minute;
	const day = 24 * hour;
	if (diff < hour) {
		return t('scm.graph.timeMinutes', { count: Math.max(1, Math.round(diff / minute)) });
	}
	if (diff < day) {
		return t('scm.graph.timeHours', { count: Math.round(diff / hour) });
	}
	if (diff < 30 * day) {
		return t('scm.graph.timeDays', { count: Math.round(diff / day) });
	}
	return formatDate(ts);
}

/**
 * 悬停正文紧凑化：去首尾空白行 + 连续空行折叠为单空行。
 * 防提交信息以空行/多空行开头时，行钳制命中空白行导致浮层大量留白。
 */
function compactBody(body: string): string {
	return body
		.replace(/\r/g, '')
		.split('\n')
		.reduce<string[]>((lines, line) => {
			const isBlank = line.trim() === '';
			// info 仅在非空行之间保留一个空行；首/尾空行丢弃
			if (isBlank && (lines.length === 0 || lines[lines.length - 1] === '')) {
				return lines;
			}
			lines.push(isBlank ? '' : line);
			return lines;
		}, [])
		.join('\n')
		.replace(/\n+$/, '');
}

/**
 * 提交悬停面板（fixed 定位 + portal 渲染，脱离虚拟列表的 transform 包含块）。
 */
export function ScmGraphHover({ rect, commit, colorSlot }: Props) {
	const { t } = useI18n();
	const panelRef = useRef<HTMLDivElement>(null);
	const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

	// 挂载后按实际尺寸钳制到视口内（右侧放不下则翻到左侧）
	useEffect(() => {
		const el = panelRef.current;
		if (!el) {
			return;
		}
		const width = el.offsetWidth || MAX_WIDTH;
		const height = el.offsetHeight || 120;
		let left = rect.right + OFFSET;
		if (left + width > window.innerWidth - VIEWPORT_MARGIN) {
			left = rect.left - width - OFFSET;
		}
		left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - width - VIEWPORT_MARGIN));
		const top = Math.max(VIEWPORT_MARGIN, Math.min(rect.top, window.innerHeight - height - VIEWPORT_MARGIN));
		setPos({ left, top });
	}, [rect]);

	/** 相对时间文案 */
	const relativeTime = useMemo(() => formatRelativeTime(commit.date, t), [commit.date, t]);

	/** 正文紧凑化结果（空白行清洗；空串则不渲染正文段） */
	const compactedBody = useMemo(() => compactBody(commit.body), [commit.body]);

	/** 提交标题（去首尾空白，防尾随换行撑行高） */
	const subject = useMemo(() => commit.subject.trim(), [commit.subject]);

	/** 变更统计文案（文件数 / 新增 / 删除） */
	const stats = commit.statistics;
	const statsText = useMemo(() => {
		if (!stats) {
			return null;
		}
		return (
			<span className="ref-scm-graph-hover-stats">
				<span>{t('scm.graph.filesChanged', { count: stats.files })}</span>
				{stats.insertions > 0 ? (
					<span className="ref-scm-graph-hover-additions">+{stats.insertions}</span>
				) : null}
				{stats.deletions > 0 ? (
					<span className="ref-scm-graph-hover-deletions">-{stats.deletions}</span>
				) : null}
			</span>
		);
	}, [stats, t]);

	return createPortal(
		<div
			ref={panelRef}
			className="ref-scm-graph-hover"
			role="tooltip"
			style={{
				left: pos?.left ?? rect.right + OFFSET,
				top: pos?.top ?? rect.top,
				maxWidth: MAX_WIDTH,
				visibility: pos ? 'visible' : 'hidden',
			}}
		>
			{/* 作者与时间 */}
			<div className="ref-scm-graph-hover-meta">
				<span className="ref-scm-graph-hover-author">{commit.author}</span>
				<span className="ref-scm-graph-hover-date" title={formatDate(commit.date)}>
					{relativeTime}
				</span>
			</div>
			{/* 提交消息（标题 + 正文；正文经空白行清洗，防浮层留白） */}
			<div className="ref-scm-graph-hover-message">
				<span className="ref-scm-graph-hover-subject">{subject}</span>
				{compactedBody ? <span className="ref-scm-graph-hover-body">{compactedBody}</span> : null}
			</div>
			{/* 变更统计 */}
			{statsText}
			{/* 引用徽章（泳道配色） */}
			{commit.refs.length > 0 ? (
				<div className="ref-scm-graph-hover-refs">
					{commit.refs.map((ref) => (
						<span
							key={`${ref.kind}-${ref.name}`}
							className={`ref-scm-graph-ref ref-scm-graph-ref--${ref.kind}`}
							style={{ background: graphColorVar(colorSlot) }}
						>
							{ref.name}
						</span>
					))}
				</div>
			) : null}
		</div>,
		document.body,
	);
}
