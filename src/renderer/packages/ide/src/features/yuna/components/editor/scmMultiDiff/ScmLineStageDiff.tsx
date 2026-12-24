/**
 * 多文件差异视图的行级操作 diff 渲染：按 hunk 分块展示，块头提供「暂存此块」，
 * 块内新增/修改行可点选后「暂存所选行」。Shiki 着色复用既有 helper。
 */
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { useDomColorScheme } from '../../../../../../../agent-chat/src/utils/useDomColorScheme';
import {
	agentFilePreviewPathToLang,
	buildGitSidebarDiffLineRender,
	ensureAgentFilePreviewLang,
	getAgentFilePreviewHighlighter,
	type GitSidebarDiffLineRender,
} from '../../../../../../../agent-chat/src/utils/agentFilePreviewShiki';
import { useI18n } from '../../../../../../../agent-chat/src/i18n';
import type { ParsedDiffHunk, ParsedDiffLine } from './diffHunks';
import type { ScmLineStageApi } from './useScmLineStage';

/** Shiki 渲染结果条目（与 buildGitSidebarDiffLineRender 返回一致） */
type LineView = GitSidebarDiffLineRender;

/** 单 hunk 渲染入参 */
interface HunkBlockProps {
	/** 目标 hunk */
	hunk: ParsedDiffHunk;
	/** 行级暂存 API */
	stage: ScmLineStageApi;
	/** 文件相对路径（Shiki 语言推断） */
	relPath: string;
}

/**
 * hunk 头部动作行：暂存此块按钮（请求期间 loading）。
 */
const HunkHeader = memo(function HunkHeader({ hunk, stage }: { hunk: ParsedDiffHunk; stage: ScmLineStageApi }) {
	const { t } = useI18n();
	/** 暂存此块（交给 stage API；按钮自身不重复管理互斥） */
	const onStage = useCallback(() => {
		void stage.stageHunk(hunk);
	}, [stage, hunk]);
	return (
		<div className="ref-scm-multidiff-hunk-head">
			<span className="ref-scm-multidiff-hunk-range">{hunk.header}</span>
			<button
				type="button"
				className="ref-scm-multidiff-hunk-btn"
				disabled={stage.busy}
				onClick={onStage}
			>
				{stage.busy ? t('common.loading') : t('scm.multiDiffStageHunk')}
			</button>
		</div>
	);
});

/** 单 hunk 块渲染 */
const HunkBlock = memo(function HunkBlock({ hunk, stage, relPath }: HunkBlockProps) {
	const { t } = useI18n();
	const colorScheme = useDomColorScheme();
	// 本块内被点选的行（modified 侧新增/修改行）
	const [selected, setSelected] = useState<Set<number>>(new Set());
	/** 切换某行点选状态 */
	const toggleLine = useCallback((lineNo: number) => {
		setSelected((prev) => {
			const next = new Set(prev);
			if (next.has(lineNo)) {
				next.delete(lineNo);
			} else {
				next.add(lineNo);
			}
			return next;
		});
	}, []);
	// 本块可选行（kind==='+' 且有 modified 行号）
	const selectableLines = useMemo(() => hunk.lines.filter((l): l is ParsedDiffLine & { newLineNo: number } => l.kind === '+' && l.newLineNo !== null), [hunk]);
	/** 暂存所选行 */
	const onStageLines = useCallback(() => {
		const picked = selectableLines.filter((l) => selected.has(l.newLineNo));
		void stage.stageLines(picked);
		setSelected(new Set());
	}, [selectableLines, selected, stage]);
	// 逐行 Shiki 着色（懒加载，与 MultiDiffFileDiff 相同模式）
	const [views, setViews] = useState<LineView[] | null>(null);
	// info hunk 内容/语言/配色变化时重建着色；卸载或再次变更时取消
	useEffect(() => {
		let cancelled = false;
		void (async () => {
			try {
				const h = await getAgentFilePreviewHighlighter();
				const lang = await ensureAgentFilePreviewLang(agentFilePreviewPathToLang(relPath));
				if (cancelled) {
					return;
				}
				const next = hunk.lines.map((line) => {
					const cls = line.kind === '+' ? 'ref-git-diff-line is-add' : line.kind === '-' ? 'ref-git-diff-line is-del' : 'ref-git-diff-line';
					return buildGitSidebarDiffLineRender(h, lang, `${line.kind} ${line.text}`.replace(/^ ([+ -])/, '$1'), cls, colorScheme);
				});
				if (!cancelled) {
					setViews(next);
				}
			} catch {
				if (!cancelled) {
					setViews(null);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [hunk, relPath, colorScheme]);
	// 所选行数（浮条显示）
	const selectedCount = selected.size;
	return (
		<div className="ref-scm-multidiff-hunk">
			<HunkHeader hunk={hunk} stage={stage} />
			{views === null
				? hunk.lines.map((line, i) => (
						<div key={i} className={line.kind === '+' ? 'ref-git-diff-line is-add' : line.kind === '-' ? 'ref-git-diff-line is-del' : 'ref-git-diff-line'}>
							{`${line.kind === ' ' ? '' : line.kind} ${line.text}`.trimStart() || '\u00a0'}
						</div>
					))
				: hunk.lines.map((line, i) => {
						const v = views[i];
						if (!v) {
							return null;
						}
						const clickable = line.kind === '+' && line.newLineNo !== null;
						return (
							<div
								key={i}
								className={`${clickable ? 'ref-scm-multidiff-line is-selectable' : ''} ${selected.has(line.newLineNo ?? -1) ? 'is-selected' : ''}`}
								onClick={clickable ? () => toggleLine(line.newLineNo!) : undefined}
								role={clickable ? 'checkbox' : undefined}
								aria-checked={clickable ? selected.has(line.newLineNo ?? -1) : undefined}
							>
								{v.mode === 'raw' ? (
									<span dangerouslySetInnerHTML={{ __html: v.html }} />
								) : (
									<>
										<span className="ref-git-diff-line-prefix" aria-hidden>{v.prefix === ' ' ? '\u00a0' : v.prefix}</span>
										<code className="ref-git-diff-line-code" dangerouslySetInnerHTML={{ __html: v.bodyHtml || '\u00a0' }} />
									</>
								)}
							</div>
						);
					})}
			{selectedCount > 0 ? (
				<div className="ref-scm-multidiff-hunk-actions">
					<button type="button" className="ref-scm-multidiff-hunk-btn" disabled={stage.busy} onClick={onStageLines}>
						{stage.busy ? t('common.loading') : `${t('scm.multiDiffStageLines')} (${selectedCount})`}
					</button>
				</div>
			) : null}
		</div>
	);
});

/** 行级操作 diff 视图入参 */
export interface ScmLineStageDiffProps {
	/** 行级暂存 API */
	stage: ScmLineStageApi;
	/** 文件相对路径 */
	relPath: string;
}

/** 行级操作 diff 视图：按 hunk 分块渲染 */
export const ScmLineStageDiff = memo(function ScmLineStageDiff({ stage, relPath }: ScmLineStageDiffProps) {
	// hunk 集合直接来自 hook 解析结果
	const hunks = stage.hunks;
	if (hunks.length === 0) {
		return null;
	}
	return (
		<div className="ref-scm-multidiff-line-stage">
			{hunks.map((hunk, i) => (
				<HunkBlock key={`${hunk.header}:${i}`} hunk={hunk} stage={stage} relPath={relPath} />
			))}
		</div>
	);
});
