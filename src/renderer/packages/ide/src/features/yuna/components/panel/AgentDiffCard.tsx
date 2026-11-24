import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
	diffPathToWorkspaceRel,
	extractDiffDisplayPath,
	firstHunkNewStartLine,
} from '../../utils/agentChatSegments';
import { classifyUnifiedDiffLines, type UnifiedDiffLineKind } from '../../utils/unifiedDiffLines';
import { parseUnifiedDiffInWorker, type ParsedUnifiedDiff } from '../../utils/agentRenderWorkerClient';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { countAgentDiffLinesForPreviewPx } from '../../utils/pretextLayout';

/** 超过该字符数的 diff 下沉 worker 解析，避免主线程同步拆分/分类超大 diff */
const DIFF_WORKER_MIN_CHARS = 96 * 1024;

function IconChevronDiff({ expanded, className }: { expanded: boolean; className?: string }) {
	return (
		<svg
			className={className}
			width="18"
			height="18"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			{expanded ? <path d="M18 15l-6-6-6 6" /> : <path d="M6 9l6 6 6-6" />}
		</svg>
	);
}

/** diff 行分类到样式的映射：hunk 内内容行（含裸 --/++ 与 ---/+++ 前缀内容）按种类着色 */
const DIFF_LINE_CLASS_BY_KIND: Record<UnifiedDiffLineKind, string> = {
	meta: 'ref-agent-diff-line is-meta',
	hunk: 'ref-agent-diff-line is-hunk',
	add: 'ref-agent-diff-line is-add',
	del: 'ref-agent-diff-line is-del',
	context: 'ref-agent-diff-line',
	skip: 'ref-agent-diff-line is-meta',
};

/** 折叠预览区大致像素上限（长行折行后由 Pretext 按真实排版高度截断，替代固定行数） */
const DIFF_PREVIEW_MAX_BODY_PX = 240;

/** 解析未就绪时的稳定空数组，避免 useMemo 依赖每次渲染变化 */
const EMPTY_LINES: string[] = [];

/** 解析未就绪时的稳定空分类数组 */
const EMPTY_LINE_KINDS: UnifiedDiffLineKind[] = [];

type Props = {
	diff: string;
	/** 当前工作区根路径，用于把 diff 里的绝对路径转成相对路径 */
	workspaceRoot?: string | null;
	/** 点击标题区：右侧打开文件并滚动到首个 hunk 对应行 */
	onOpenFile?: (
		relPath: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { diff?: string | null }
	) => void;
};

/** 小 diff 同步解析，大 diff 由 worker 异步解析；未就绪时返回 null */
function useParsedDiff(diff: string): ParsedUnifiedDiff | null {
	const useWorker = diff.length >= DIFF_WORKER_MIN_CHARS;
	// 小 diff：同步解析，保证首帧即完整展示，不引入闪烁
	const syncParsed = useMemo<ParsedUnifiedDiff | null>(() => {
		if (useWorker) return null;
		const lines = diff.split('\n');
		return { lines, kinds: classifyUnifiedDiffLines(lines), truncated: false };
	}, [diff, useWorker]);
	// 大 diff：worker 解析结果；worker 失败时客户端已回退主线程解析
	const [asyncParsed, setAsyncParsed] = useState<ParsedUnifiedDiff | null>(null);

	useEffect(() => {
		if (!useWorker) {
			setAsyncParsed(null);
			return;
		}
		let cancelled = false;
		setAsyncParsed(null);
		void parseUnifiedDiffInWorker(diff).then(
			(parsed) => {
				if (!cancelled) setAsyncParsed(parsed);
			},
			() => {
				if (!cancelled) setAsyncParsed(null);
			}
		);
		return () => {
			cancelled = true;
		};
	}, [diff, useWorker]);

	return useWorker ? asyncParsed : syncParsed;
}

/** 从行分类统计增删数量，避免对 diff 再做一次全量分类 */
function countDiffStatsFromKinds(kinds: readonly UnifiedDiffLineKind[]): {
	additions: number;
	deletions: number;
} {
	let additions = 0;
	let deletions = 0;
	for (const kind of kinds) {
		if (kind === 'add') additions += 1;
		else if (kind === 'del') deletions += 1;
	}
	return { additions, deletions };
}

export const AgentDiffCard = memo(function AgentDiffCard({ diff, workspaceRoot, onOpenFile }: Props) {
	const rawPath = extractDiffDisplayPath(diff);
	const rel = diffPathToWorkspaceRel(rawPath, workspaceRoot);
	const openTarget = (rel || rawPath.replace(/\\/g, '/')).trim();
	const base = openTarget.split('/').pop() || rawPath.replace(/\\/g, '/').split('/').pop() || rawPath;
	const parsed = useParsedDiff(diff);
	const lines = parsed?.lines ?? EMPTY_LINES;
	const lineKinds = parsed?.kinds ?? EMPTY_LINE_KINDS;
	const stats = useMemo(() => countDiffStatsFromKinds(lineKinds), [lineKinds]);
	const [expanded, setExpanded] = useState(false);
	const revealLine = firstHunkNewStartLine(diff);
	const linesMeasureRef = useRef<HTMLDivElement>(null);
	const [linesInnerWidth, setLinesInnerWidth] = useState(280);

	useLayoutEffect(() => {
		const el = linesMeasureRef.current;
		if (!el) {
			return;
		}
		const apply = (w: number) => {
			if (w > 0) {
				setLinesInnerWidth(w);
			}
		};
		apply(el.getBoundingClientRect().width);
		const ro = new ResizeObserver((entries) => {
			const w = entries[0]?.contentRect.width ?? 0;
			apply(w);
		});
		ro.observe(el);
		return () => ro.disconnect();
	}, []);

	const previewLineCount = useMemo(() => {
		if (!parsed) {
			return 0;
		}
		if (expanded) {
			return lines.length;
		}
		return countAgentDiffLinesForPreviewPx(lines, linesInnerWidth, DIFF_PREVIEW_MAX_BODY_PX);
	}, [parsed, lines, linesInnerWidth, expanded]);

	const needsCollapse = parsed != null && previewLineCount < lines.length;
	const visibleLines = expanded ? lines : lines.slice(0, previewLineCount);
	const hiddenCount = needsCollapse ? lines.length - previewLineCount : 0;

	const canOpen = Boolean(onOpenFile && openTarget);

	const handleOpen = () => {
		if (!onOpenFile || !openTarget) {
			return;
		}
		onOpenFile(openTarget, revealLine ?? undefined, undefined, { diff });
	};

	const headInner = (
		<>
			<span className="ref-agent-diff-card-ico" aria-hidden>
				<FileTypeIcon fileName={base} isDirectory={false} className="ref-agent-diff-card-ico-svg" />
			</span>
			<span className="ref-agent-diff-card-name" title={rawPath}>
				{base}
			</span>
			{/* 大 diff 解析完成前不展示统计，避免以 0 误导用户 */}
			{parsed ? (
				<span className="ref-agent-diff-card-stats">
					{stats.additions > 0 ? <span className="ref-agent-diff-stat-add">+{stats.additions}</span> : null}
					{stats.deletions > 0 ? <span className="ref-agent-diff-stat-del">−{stats.deletions}</span> : null}
					{stats.additions === 0 && stats.deletions === 0 ? (
						<span className="ref-agent-diff-stat-neutral">0</span>
					) : null}
				</span>
			) : null}
		</>
	);

	const pathLine =
		openTarget !== base ? (
			<div className="ref-agent-diff-card-path" title={openTarget}>
				{openTarget}
			</div>
		) : null;

	return (
		<div className="ref-agent-diff-card" role="article" aria-label={`改动：${base}`}>
			{canOpen ? (
				<button
					type="button"
					className="ref-agent-diff-card-open"
					aria-label={`在右侧打开 ${openTarget}${revealLine ? `，定位约第 ${revealLine} 行` : ''}`}
					onClick={handleOpen}
				>
					<div className="ref-agent-diff-card-head">{headInner}</div>
					{pathLine}
				</button>
			) : (
				<div className="ref-agent-diff-card-head">{headInner}</div>
			)}
			<div
				className={[
					'ref-agent-diff-card-body',
					needsCollapse && !expanded ? 'ref-agent-diff-card-body--preview' : 'ref-agent-diff-card-body--expanded',
				].join(' ')}
			>
				<div ref={linesMeasureRef} className="ref-agent-diff-lines" role="region" aria-label="Unified diff">
					{parsed ? (
						visibleLines.map((line, i) => (
							<div key={i} className={DIFF_LINE_CLASS_BY_KIND[lineKinds[i] ?? 'context']}>
								{line || '\u00a0'}
							</div>
						))
					) : (
						// 大 diff 解析中的轻量占位：保持卡片结构稳定，避免主线程同步解析卡顿
						<div className="ref-agent-diff-line is-meta">正在解析 diff…</div>
					)}
				</div>
				{needsCollapse ? (
					<div className={['ref-agent-diff-preview-chrome', expanded ? 'is-expanded' : ''].filter(Boolean).join(' ')}>
						{!expanded ? <div className="ref-agent-diff-preview-fade" aria-hidden /> : null}
						<button
							type="button"
							className="ref-agent-diff-toggle"
							aria-expanded={expanded}
							aria-label={
								expanded ? '收起 diff，仅显示预览' : `展开全部 diff（还有 ${hiddenCount} 行）`
							}
							onClick={(e) => {
								e.stopPropagation();
								setExpanded((ex) => !ex);
							}}
						>
							<IconChevronDiff expanded={expanded} className="ref-agent-diff-toggle-ico" />
						</button>
					</div>
				) : null}
			</div>
		</div>
	);
});
