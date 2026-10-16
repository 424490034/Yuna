/**
 * EditorLeftSidebarProblemsPane — 问题面板（读取 markers 的只读列表）。
 *
 * 纯展示：数据由 useWorkspaceProblems 提供，点击条目经回调跳转到对应位置。
 */
import type { TFunction } from '../../i18n';
import type { ProblemCounts } from '../../utils/problemsCore';
import type { WorkspaceProblem } from '../../hooks/useWorkspaceProblems';

/** 严重级别 → 样式类后缀 */
const SEVERITY_CLASS: Record<WorkspaceProblem['severity'], string> = {
	error: 'is-error',
	warning: 'is-warning',
	info: 'is-info',
};

export function EditorLeftSidebarProblemsPane({
	problems,
	counts,
	t,
	onOpen,
}: {
	problems: WorkspaceProblem[];
	counts: ProblemCounts;
	t: TFunction;
	onOpen: (rel: string, rootKey: string, line: number) => void;
}) {
	if (problems.length === 0) {
		return (
			<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
				<div className="ref-editor-sidebar-empty">
					<p className="ref-editor-sidebar-empty-copy">{t('app.problemsEmpty')}</p>
				</div>
			</div>
		);
	}
	return (
		<div className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list">
			{problems.map((problem, index) => (
				<button
					key={`${problem.resource}:${problem.line}:${problem.column}:${index}`}
					type="button"
					className={`ref-problems-row ${SEVERITY_CLASS[problem.severity]}`}
					title={`${problem.message} (${problem.source || t('app.problemsLine', { line: problem.line })})`}
					onClick={() => onOpen(problem.rel, problem.rootKey, problem.line)}
				>
					<span className="ref-problems-message">{problem.message}</span>
					<span className="ref-problems-meta">
						{problem.rel}:{problem.line}:{problem.column}
						{problem.source ? ` · ${problem.source}` : ''}
					</span>
				</button>
			))}
			<span className="ref-problems-counts" aria-hidden>
				{counts.error}/{counts.warning}/{counts.info}
			</span>
		</div>
	);
}
