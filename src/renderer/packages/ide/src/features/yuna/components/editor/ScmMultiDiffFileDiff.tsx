/**
 * 多文件差异视图的单文件 diff 渲染：Shiki 逐行着色（复用 sidebar diff 渲染 helper 与样式类）。
 */
import { memo, useEffect, useMemo, useState } from 'react';
import { useDomColorScheme } from '../../utils/useDomColorScheme';
import {
	agentFilePreviewPathToLang,
	buildGitSidebarDiffLineRender,
	ensureAgentFilePreviewLang,
	getAgentFilePreviewHighlighter,
	type GitSidebarDiffLineRender,
} from '../../utils/agentFilePreviewShiki';

/** 单文件 diff 最大渲染行数（超大 diff 截断，避免一次性着色过多行） */
const MAX_DIFF_LINES = 5000;

/** diff 行类名（+/−/元信息行着色，供 ref-git-diff-line 样式复用） */
function diffLineClass(line: string): string {
	const base = 'ref-git-diff-line';
	if (line.startsWith('+') && !line.startsWith('+++')) {
		return `${base} is-add`;
	}
	if (line.startsWith('-') && !line.startsWith('---')) {
		return `${base} is-del`;
	}
	if (
		line.startsWith('diff --git') ||
		line.startsWith('index ') ||
		line.startsWith('--- ') ||
		line.startsWith('+++ ') ||
		line.startsWith('Binary files ') ||
		line.startsWith('GIT binary patch') ||
		line.startsWith('\\')
	) {
		return `${base} is-meta`;
	}
	return base;
}

/** 单文件 diff：Shiki 逐行着色（复用 sidebar diff 渲染 helper 与样式类） */
export const MultiDiffFileDiff = memo(function MultiDiffFileDiff({ diff, relPath }: { diff: string; relPath: string }) {
	const colorScheme = useDomColorScheme();
	const lines = useMemo(() => diff.split('\n').slice(0, MAX_DIFF_LINES), [diff]);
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
				const next = lines.map((line) => buildGitSidebarDiffLineRender(h, lang, line, diffLineClass(line), colorScheme));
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
	}, [lines, relPath, colorScheme]);

	return (
		<div className="ref-scm-multidiff-diff">
			{views === null
				? lines.map((line, i) => (
						<div key={i} className={diffLineClass(line)}>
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
