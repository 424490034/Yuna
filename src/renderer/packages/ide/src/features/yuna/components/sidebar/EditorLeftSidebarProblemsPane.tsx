/**
 * EditorLeftSidebarProblemsPane — 问题面板（读取 markers 的只读列表，按文件分组折叠）。
 *
 * 纯展示：数据由 useWorkspaceProblems 提供，按文件分组（错误优先排序），
 * 文件头展示文件名 + 严重度计数徽标并可折叠；点击问题行跳转到对应位置。
 */
import { memo, useCallback, useMemo, useState } from 'react';
import type { TFunction } from '../../i18n';
import type { ProblemCounts } from '../../utils/problemsCore';
import type { WorkspaceProblem } from '../../hooks/useWorkspaceProblems';

/** 严重级别 → 样式类后缀 */
const SEVERITY_CLASS: Record<WorkspaceProblem['severity'], string> = {
	error: 'is-error',
	warning: 'is-warning',
	info: 'is-info',
};

/** 文件分组模型（分组头数据源） */
interface ProblemFileGroup {
	/** 分组键（rootKey:rel） */
	key: string;
	/** 文件名（路径末段） */
	name: string;
	/** 工作区相对路径（title 展示） */
	rel: string;
	/** 组内问题行 */
	problems: WorkspaceProblem[];
	/** 各级别计数 */
	errors: number;
	warnings: number;
	infos: number;
}

/** 按文件分组（保持上游错误优先序；组内计数就地累加） */
function groupByFile(problems: WorkspaceProblem[]): ProblemFileGroup[] {
	const groups: ProblemFileGroup[] = [];
	const index = new Map<string, ProblemFileGroup>();
	for (const problem of problems) {
		const key = `${problem.rootKey}:${problem.rel}`;
		let group = index.get(key);
		if (!group) {
			const segments = problem.rel.split('/');
			group = {
				key,
				name: segments[segments.length - 1] ?? problem.rel,
				rel: problem.rel,
				problems: [],
				errors: 0,
				warnings: 0,
				infos: 0,
			};
			index.set(key, group);
			groups.push(group);
		}
		group.problems.push(problem);
		if (problem.severity === 'error') {
			group.errors += 1;
		} else if (problem.severity === 'warning') {
			group.warnings += 1;
		} else {
			group.infos += 1;
		}
	}
	return groups;
}

/** 严重度计数徽标（非零才渲染） */
function SeverityBadge({ kind, count }: { kind: 'error' | 'warning' | 'info'; count: number }) {
	if (count <= 0) {
		return null;
	}
	return (
		<span className={`ref-problems-badge ref-problems-badge--${kind}`} title={`${count}`}>
			{count}
		</span>
	);
}

/** 问题面板组件（按文件分组折叠；默认全展开） */
export const EditorLeftSidebarProblemsPane = memo(function EditorLeftSidebarProblemsPane({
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
	// 已折叠文件分组（key 集合；默认全展开）
	const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());

	// 按文件分组（上游列表已按错误优先排序，分组序随首个问题出现序）
	const groups = useMemo(() => groupByFile(problems), [problems]);

	/** 切换分组折叠态 */
	const toggleGroup = useCallback((key: string) => {
		setCollapsed((prev) => {
			const next = new Set(prev);
			if (next.has(key)) {
				next.delete(key);
			} else {
				next.add(key);
			}
			return next;
		});
	}, []);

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
		<div
			className="ref-editor-sidebar-scroll ref-editor-sidebar-scroll--list"
			// info 顶部计数摘要（错误/警告/信息；aria-hidden 由视觉徽标承载语义）
			role="status"
			title={`${t('app.tabProblems')} ${counts.error}/${counts.warning}/${counts.info}`}
		>
			<div className="ref-problems-summary" aria-hidden>
				<SeverityBadge kind="error" count={counts.error} />
				<SeverityBadge kind="warning" count={counts.warning} />
				<SeverityBadge kind="info" count={counts.info} />
			</div>
			{groups.map((group) => {
				const isCollapsed = collapsed.has(group.key);
				return (
					<div key={group.key} className="ref-problems-group">
						<button
							type="button"
							className="ref-problems-file-head"
							aria-expanded={!isCollapsed}
							title={group.rel}
							onClick={() => toggleGroup(group.key)}
						>
							<span className={`ref-problems-chev ${isCollapsed ? 'is-collapsed' : ''}`} aria-hidden>
								▸
							</span>
							<span className="ref-problems-file-name">{group.name}</span>
							<span className="ref-problems-file-counts" aria-hidden>
								{/* info 组内计数按严重度展示序过滤渲染 */}
								{group.errors > 0 ? <span className="ref-problems-badge ref-problems-badge--error">{group.errors}</span> : null}
								{group.warnings > 0 ? (
									<span className="ref-problems-badge ref-problems-badge--warning">{group.warnings}</span>
								) : null}
								{group.infos > 0 ? <span className="ref-problems-badge ref-problems-badge--info">{group.infos}</span> : null}
							</span>
						</button>
						{!isCollapsed
							? group.problems.map((problem, index) => (
									<button
										key={`${problem.resource}:${problem.line}:${problem.column}:${index}`}
										type="button"
										className={`ref-problems-row ${SEVERITY_CLASS[problem.severity]}`}
										title={`${problem.message} (${problem.source || t('app.problemsLine', { line: problem.line })})`}
										onClick={() => onOpen(problem.rel, problem.rootKey, problem.line)}
									>
										{/* info 严重度点标 + 消息（单行省略）+ 位置（次级文本，单行省略） */}
										<span className="ref-problems-dot" aria-hidden />
										<span className="ref-problems-message">{problem.message}</span>
										<span className="ref-problems-meta">
											{problem.line}:{problem.column}
											{problem.source ? ` · ${problem.source}` : ''}
										</span>
									</button>
								))
							: null}
					</div>
				);
			})}
		</div>
	);
});
