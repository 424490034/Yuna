/**
 * Agent diff 行列表：负责逐词高亮、未变更上下文折叠占位与行渲染。
 */
import { memo, type ReactElement } from 'react';
import type { UnifiedDiffLineKind } from '../../utils/unifiedDiffLines';
import type { DiffFoldedRow, DiffWordSegment } from '../../utils/diffEnhancements';
import { useI18n } from '../../i18n/I18nContext';

/** diff 行分类到样式的映射：hunk 内内容行按种类着色 */
const DIFF_LINE_CLASS_BY_KIND: Record<UnifiedDiffLineKind, string> = {
	meta: 'ref-agent-diff-line is-meta',
	hunk: 'ref-agent-diff-line is-hunk',
	add: 'ref-agent-diff-line is-add',
	del: 'ref-agent-diff-line is-del',
	context: 'ref-agent-diff-line',
	skip: 'ref-agent-diff-line is-meta',
};

/** 折叠展开后逐行渲染时使用的键前缀 */
const FOLD_ROW_PREFIX = 'fold-';

/** 无行内高亮时的稳定空数组，避免映射查询返回 undefined 造成分支抖动 */
const EMPTY_SEGMENTS: DiffWordSegment[] = [];

/** 行列表组件入参 */
interface AgentDiffLineListProps {
	/** diff 原始行 */
	lines: readonly string[];
	/** 与 lines 等长的行分类 */
	kinds: readonly UnifiedDiffLineKind[];
	/** 折叠后的行结构 */
	rows: readonly DiffFoldedRow[];
	/** 行索引到逐词片段的映射 */
	wordHighlights: ReadonlyMap<number, DiffWordSegment[]>;
	/** 已展开的折叠区间起始索引集合 */
	expandedFolds: ReadonlySet<number>;
	/** 展开指定折叠区间 */
	onExpandFold: (startIndex: number) => void;
}

/** 方向箭头图标，用于折叠/展开控件 */
export function IconChevronDiff({ expanded, className }: { expanded: boolean; className?: string }) {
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

/** 单行渲染入参 */
interface DiffLineProps {
	/** 行文本（含 diff 前导标记） */
	text: string;
	/** 行分类 */
	kind: UnifiedDiffLineKind;
	/** 该行的逐词片段 */
	segments: DiffWordSegment[];
}

/**
 * 渲染单行 diff：add/del 行存在逐词片段时按片段着色，否则整行着色。
 * @param props 行文本、分类与逐词片段
 * @returns 行元素
 */
function DiffLine({ text, kind, segments }: DiffLineProps): ReactElement {
	const className = DIFF_LINE_CLASS_BY_KIND[kind];
	// 仅新增/删除行且片段非空时启用逐词高亮
	if ((kind === 'add' || kind === 'del') && segments.length > 0) {
		return (
			<div className={className}>
				<span className="ref-agent-diff-prefix" aria-hidden>
					{text.slice(0, 1)}
				</span>
				{segments.map((segment, index) =>
					segment.kind === 'equal' ? (
						<span key={index}>{segment.text}</span>
					) : (
						<span key={index} className={`ref-agent-diff-word is-${segment.kind}`}>
							{segment.text}
						</span>
					)
				)}
			</div>
		);
	}
	return <div className={className}>{text || '\u00a0'}</div>;
}

/**
 * 渲染折叠区间内的全部原始行。
 * @param props 原始行、分类、逐词映射与折叠区间
 * @returns 展开后的行元素数组
 */
function renderExpandedFold(props: {
	row: Extract<DiffFoldedRow, { type: 'fold' }>;
	lines: readonly string[];
	kinds: readonly UnifiedDiffLineKind[];
	wordHighlights: ReadonlyMap<number, DiffWordSegment[]>;
}): ReactElement[] {
	const { row, lines, kinds, wordHighlights } = props;
	const elements: ReactElement[] = [];
	for (let index = row.startIndex; index < row.endIndex; index += 1) {
		elements.push(
			<DiffLine
				key={`line-${index}`}
				text={lines[index] ?? ''}
				kind={kinds[index] ?? 'context'}
				segments={wordHighlights.get(index) ?? EMPTY_SEGMENTS}
			/>
		);
	}
	return elements;
}

export const AgentDiffLineList = memo(function AgentDiffLineList({
	lines,
	kinds,
	rows,
	wordHighlights,
	expandedFolds,
	onExpandFold,
}: AgentDiffLineListProps) {
	const { t } = useI18n();
	return (
		<>
			{rows.map((row) => {
				if (row.type === 'line') {
					return (
						<DiffLine
							key={`line-${row.index}`}
							text={row.text}
							kind={row.kind}
							segments={wordHighlights.get(row.index) ?? EMPTY_SEGMENTS}
						/>
					);
				}
				// 已展开的折叠区间直接渲染原始行
				if (expandedFolds.has(row.startIndex)) {
					return (
						<div key={`${FOLD_ROW_PREFIX}${row.startIndex}`}>
							{renderExpandedFold({ row, lines, kinds, wordHighlights })}
						</div>
					);
				}
				// 未展开时渲染一行可点击的上下文折叠提示
				return (
					<button
						key={`${FOLD_ROW_PREFIX}${row.startIndex}`}
						type="button"
						className="ref-agent-diff-fold"
						aria-expanded={false}
						aria-label={t('agent.diff.expandContext', { count: row.count })}
						onClick={() => onExpandFold(row.startIndex)}
					>
						<IconChevronDiff expanded={false} className="ref-agent-diff-fold-ico" />
						<span className="ref-agent-diff-fold-label">
							{t('agent.diff.expandContext', { count: row.count })}
						</span>
					</button>
				);
			})}
		</>
	);
});
