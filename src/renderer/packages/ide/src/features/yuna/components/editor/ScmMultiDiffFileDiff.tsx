/**
 * 多文件差异视图的单文件 diff 渲染：Shiki 逐行着色（复用 sidebar diff 渲染 helper 与样式类）。
 */
import { memo, useEffect, useMemo, useState } from 'react';
import { useDomColorScheme } from '../../../../../../agent-chat/src/utils/useDomColorScheme';
import {
	agentFilePreviewPathToLang,
	buildGitSidebarDiffLineRender,
	ensureAgentFilePreviewLang,
	getAgentFilePreviewHighlighter,
	type GitSidebarDiffLineRender,
} from '../../../../../../agent-chat/src/utils/agentFilePreviewShiki';
import { classifyUnifiedDiffLines, type UnifiedDiffLineKind } from '../../../../../../agent-chat/src/utils/unifiedDiffLines';

/** 单文件 diff 最大渲染行数（超大 diff 截断，避免一次性着色过多行） */
const MAX_DIFF_LINES = 5000;

/** diff 行分类到样式的映射：hunk 内内容行（含 ---/+++ 前缀内容）按增删着色，其余保留既有观感 */
const GIT_DIFF_LINE_CLASS_BY_KIND: Record<UnifiedDiffLineKind, string> = {
	meta: 'ref-git-diff-line is-meta',
	hunk: 'ref-git-diff-line',
	add: 'ref-git-diff-line is-add',
	del: 'ref-git-diff-line is-del',
	context: 'ref-git-diff-line',
	skip: 'ref-git-diff-line is-meta',
};

/** 单文件 diff：Shiki 逐行着色（复用 sidebar diff 渲染 helper 与样式类） */
export const MultiDiffFileDiff = memo(function MultiDiffFileDiff({ diff, relPath }: { diff: string; relPath: string }) {
	const colorScheme = useDomColorScheme();
	const lines = useMemo(() => diff.split('\n').slice(0, MAX_DIFF_LINES), [diff]);
	const lineClasses = useMemo(() => classifyUnifiedDiffLines(lines).map((kind) => GIT_DIFF_LINE_CLASS_BY_KIND[kind]), [lines]);
	const [views, setViews] = useState<GitSidebarDiffLineRender[] | null>(null);

	// info 行集合或语言/配色变化时重建着色结果；卸载或再次变更时取消
	useEffect(() => {
		if (lines.length === 0) {
			setViews([]);
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const h = await getAgentFilePreviewHighlighter();
				const lang = await ensureAgentFilePreviewLang(agentFilePreviewPathToLang(relPath));
				if (cancelled) {
					return;
				}
				const next = lines.map((line, i) => buildGitSidebarDiffLineRender(h, lang, line, lineClasses[i] ?? 'ref-git-diff-line', colorScheme));
				if (!cancelled) {
					setViews(next);
				}
			} catch (e) {
				console.warn('[MultiDiffFileDiff] Shiki 高亮失败', e);
				if (!cancelled) {
					setViews(null);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [lines, lineClasses, relPath, colorScheme]);

	return (
		<div className="ref-scm-multidiff-diff">
			{views === null
				? lines.map((line, i) => (
						<div key={i} className={lineClasses[i] ?? 'ref-git-diff-line'}>
							{line || '\u00a0'}
						</div>
					))
				: views.map((v, i) =>
						v.mode === 'raw' ? (
							<div key={i} className={v.className} dangerouslySetInnerHTML={{ __html: v.html }} />
						) : (
							<div key={i} className={`${v.className} ref-git-diff-line--shiki`}>
								<span className="ref-git-diff-line-prefix" aria-hidden>
									{v.prefix === ' ' ? '\u00a0' : v.prefix}
								</span>
								<code className="ref-git-diff-line-code" dangerouslySetInnerHTML={{ __html: v.bodyHtml || '\u00a0' }} />
							</div>
						)
					)}
		</div>
	);
});
