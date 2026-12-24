import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
	diffPathToWorkspaceRel,
	extractDiffDisplayPath,
	firstHunkNewStartLine,
} from '../../utils/agentChatSegments';
import type { UnifiedDiffLineKind } from '../../utils/unifiedDiffLines';
import {
	computeDiffWordHighlights,
	countDiffStatsFromKinds,
	foldDiffContext,
	type DiffFoldedRow,
	type DiffWordSegment,
} from '../../utils/diffEnhancements';
import { FileTypeIcon } from '../common/fileTypeIcons';
import { countAgentDiffLinesForPreviewPx } from '../../utils/pretextLayout';
import { useI18n } from '../../i18n/I18nContext';
import { AgentDiffLineList, IconChevronDiff } from './AgentDiffLineList';
import { useParsedDiff } from './hooks/useAgentDiffParsed';
import { ForgeDiffExtensionPanel } from '../sidebar/forge/ForgeCompatibilitySlots';
import { getDshCurrentSessionSource } from '../../extensions/dshRuntime/dshUiWorkspaceService';

/** 折叠预览区大致像素上限（长行折行后由 Pretext 按真实排版高度截断，替代固定行数） */
const DIFF_PREVIEW_MAX_BODY_PX = 240;

/** 解析未就绪时的稳定空数组，避免 useMemo 依赖每次渲染变化 */
const EMPTY_LINES: string[] = [];

/** 解析未就绪时的稳定空分类数组 */
const EMPTY_LINE_KINDS: UnifiedDiffLineKind[] = [];

/** 解析未就绪时的稳定空折叠行数组 */
const EMPTY_ROWS: DiffFoldedRow[] = [];

/** 解析未就绪时的稳定空逐词映射 */
const EMPTY_WORD_HIGHLIGHTS: ReadonlyMap<number, DiffWordSegment[]> = new Map();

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

export const AgentDiffCard = memo(function AgentDiffCard({ diff, workspaceRoot, onOpenFile }: Props) {
	const { t } = useI18n();
	const dshCurrentSessionSource = getDshCurrentSessionSource();
	const dshCurrentSession = useSyncExternalStore(
		dshCurrentSessionSource.subscribe,
		dshCurrentSessionSource.getSnapshot,
		dshCurrentSessionSource.getSnapshot,
	);
	const rawPath = extractDiffDisplayPath(diff);
	const rel = diffPathToWorkspaceRel(rawPath, workspaceRoot);
	const openTarget = (rel || rawPath.replace(/\\/g, '/')).trim();
	const base = openTarget.split('/').pop() || rawPath.replace(/\\/g, '/').split('/').pop() || rawPath;
	const parsed = useParsedDiff(diff);
	const lines = parsed?.lines ?? EMPTY_LINES;
	const lineKinds = parsed?.kinds ?? EMPTY_LINE_KINDS;
	const stats = useMemo(() => countDiffStatsFromKinds(lineKinds), [lineKinds]);
	const [expanded, setExpanded] = useState(false);
	// 已展开的上下文折叠区间：以折叠段起始行索引为键
	const [expandedFolds, setExpandedFolds] = useState<ReadonlySet<number>>(() => new Set<number>());
	const revealLine = firstHunkNewStartLine(diff);
	const linesMeasureRef = useRef<HTMLDivElement>(null);
	const [linesInnerWidth, setLinesInnerWidth] = useState(280);

	// diff 变化时清空折叠展开状态，避免旧索引套用到新内容
	useEffect(() => {
		setExpandedFolds((current) => (current.size === 0 ? current : new Set<number>()));
	}, [diff]);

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
	const hiddenCount = needsCollapse ? lines.length - previewLineCount : 0;

	// 逐词高亮映射：仅对成对的新增/删除行计算，解析未就绪时使用稳定空映射
	const wordHighlights = useMemo<ReadonlyMap<number, DiffWordSegment[]>>(
		() => (parsed ? computeDiffWordHighlights(lines, lineKinds) : EMPTY_WORD_HIGHLIGHTS),
		[parsed, lines, lineKinds]
	);

	// 行结构：预览截断时保持既有比例不折叠，完整展示时折叠长段未变更上下文
	const rows = useMemo<DiffFoldedRow[]>(() => {
		if (!parsed) {
			return EMPTY_ROWS;
		}
		if (needsCollapse && !expanded) {
			return lines.slice(0, previewLineCount).map((text, index) => ({
				type: 'line' as const,
				index,
				text,
				kind: lineKinds[index] ?? 'context',
			}));
		}
		return foldDiffContext(lines, 3, lineKinds);
	}, [parsed, needsCollapse, expanded, previewLineCount, lines, lineKinds]);

	// 展开指定上下文折叠区间
	const handleExpandFold = useCallback((startIndex: number) => {
		setExpandedFolds((current) => {
			if (current.has(startIndex)) {
				return current;
			}
			const next = new Set(current);
			next.add(startIndex);
			return next;
		});
	}, []);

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
		<div className="ref-agent-diff-card" role="article" aria-label={t('agent.diff.cardAria', { name: base })}>
			{canOpen ? (
				<button
					type="button"
					className="ref-agent-diff-card-open"
					aria-label={
						revealLine
							? t('agent.diff.openAriaWithLine', { path: openTarget, line: revealLine })
							: t('agent.diff.openAria', { path: openTarget })
					}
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
				<div ref={linesMeasureRef} className="ref-agent-diff-lines" role="region" aria-label={t('agent.diff.linesAria')}>
					{parsed ? (
						<AgentDiffLineList
							lines={lines}
							kinds={lineKinds}
							rows={rows}
							wordHighlights={wordHighlights}
							expandedFolds={expandedFolds}
							onExpandFold={handleExpandFold}
						/>
					) : (
						// 大 diff 解析中的轻量占位：保持卡片结构稳定，避免主线程同步解析卡顿
						<div className="ref-agent-diff-line is-meta">{t('agent.diff.parsePending')}</div>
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
								expanded
									? t('agent.diff.collapseAria')
									: t('agent.diff.expandAllAria', { count: hiddenCount })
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
			<ForgeDiffExtensionPanel
				t={t}
				sessionId={dshCurrentSession.sessionId ?? null}
				path={rel || openTarget}
				startLine={Math.max(1, revealLine ?? 1)}
				endLine={Math.max(1, revealLine ?? 1)}
				digest={`ide:${openTarget}:${diff.length}:${diff.slice(0, 48)}`}
			/>
		</div>
	);
});
