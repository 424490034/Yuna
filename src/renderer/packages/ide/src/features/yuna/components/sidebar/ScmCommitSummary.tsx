import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../i18n';
import { shouldRenderCommitSummary, type ScmCommitGroupKey, type ScmCommitSummary } from '../../utils/scmCommitSummary';

type Props = {
	/** 提交摘要（勾选态已与暂存区一致） */
	summary: ScmCommitSummary;
	/** 文案函数 */
	t: TFunction;
	/** 写操作进行中：禁用全部勾选，防并发改暂存区 */
	disabled: boolean;
	/** 勾选变更：next=true 立即暂存，false 立即取消暂存 */
	onToggle: (path: string, next: boolean) => void;
};

/** 分组标题 i18n 键（复用变更列表既有键，保证两处措辞一致） */
const GROUP_LABEL_KEYS: Record<ScmCommitGroupKey, string> = {
	conflict: 'scm.conflicts',
	staged: 'scm.staged',
	unstaged: 'scm.unstaged',
	untracked: 'scm.untracked',
};

/** 取文件名（摘要行只展示文件名，完整路径走 title） */
function baseName(path: string): string {
	return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * SCM 提交摘要区：列出本次提交将包含的文件，每项带勾选框可排除，
 * 并在标题行给出数量（全部纳入时给总数，有排除时给「已纳入 / 总数」）。
 */
export function ScmCommitSummary({ summary, t, disabled, onToggle }: Props) {
	// 数量文案：自动全量纳入时显式说明，避免与「已勾选 0 个」矛盾
	const countText = useMemo(() => {
		if (summary.autoStageAll) {
			return t('scm.commitSummaryAutoStageAll', { count: summary.commitCount });
		}
		if (summary.included < summary.total) {
			return t('scm.commitSummaryIncluded', { included: summary.included, total: summary.total });
		}
		return t('scm.commitSummaryTotal', { total: summary.total });
	}, [summary.autoStageAll, summary.commitCount, summary.included, summary.total, t]);

	// 无变更时不渲染摘要区
	if (!shouldRenderCommitSummary(summary)) {
		return null;
	}

	return (
		<div className="ref-scm-commit-summary" data-testid="commit-summary">
			{/* 数量行：本次提交实际会包含的文件数 */}
			<div className="ref-scm-commit-summary-head" data-testid="commit-summary-count">
				{countText}
			</div>
			{/* 分组文件列表（空分组不渲染） */}
			{summary.groups.map((group) =>
				group.items.length === 0 ? null : (
					<div key={group.key} className="ref-scm-commit-summary-group">
						<div className="ref-scm-commit-summary-group-head">
							<span>{t(GROUP_LABEL_KEYS[group.key])}</span>
							<span className="ref-scm-section-count">{group.items.length}</span>
						</div>
						{group.items.map((item) => (
							<CommitSummaryItem
								key={`${group.key}:${item.path}`}
								path={item.path}
								included={item.included}
								disabled={disabled}
								onToggle={onToggle}
							/>
						))}
					</div>
				)
			)}
		</div>
	);
}

/** 摘要单行（勾选框 + 文件名；点击整行等价于切换勾选） */
function CommitSummaryItem({
	path,
	included,
	disabled,
	onToggle,
}: {
	/** 仓库相对路径 */
	path: string;
	/** 是否已纳入本次提交 */
	included: boolean;
	/** 写操作进行中 */
	disabled: boolean;
	/** 勾选变更回调 */
	onToggle: (path: string, next: boolean) => void;
}) {
	// 勾选切换（受控：由父层落库到真实暂存区）
	const handleChange = useCallback(
		(e: React.ChangeEvent<HTMLInputElement>) => {
			onToggle(path, e.target.checked);
		},
		[onToggle, path]
	);
	return (
		<label className="ref-scm-commit-summary-item" title={path}>
			<input type="checkbox" checked={included} disabled={disabled} onChange={handleChange} />
			<span className="ref-scm-commit-summary-name">{baseName(path)}</span>
		</label>
	);
}
