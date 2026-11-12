/**
 * 存储库仓库头 — 折叠开关、仓库名、分支、同步计数与刷新按钮。
 *
 * 整行可点击切换展开，行内刷新按钮阻止冒泡。
 */

import { useCallback, useMemo, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { IconChevron, IconGitSCM, IconRefresh } from '../../../common/icons';
import type { ScmRepositoriesRepoView } from './types';

/** 仓库头属性 */
export interface ScmRepositoriesRepoHeaderProps {
	/** 仓库展示模型 */
	repo: ScmRepositoriesRepoView;
	/** 是否已展开 */
	expanded: boolean;
	/** 切换展开 */
	onToggle(rootKey: string): void;
	/** 刷新仓库 */
	onRefresh?(rootKey: string): void;
	/** 刷新按钮文案 */
	refreshLabel: string;
}

/** 计算上游同步计数（无上游或无差异时返回 null） */
function syncCounts(sync?: ScmRepositoriesRepoView['sync']): { ahead: number; behind: number } | null {
	if (!sync || !sync.hasUpstream || (sync.ahead === 0 && sync.behind === 0)) {
		return null;
	}
	return { ahead: sync.ahead, behind: sync.behind };
}

/** 存储库仓库头 */
export function ScmRepositoriesRepoHeader({
	repo,
	expanded,
	onToggle,
	onRefresh,
	refreshLabel,
}: ScmRepositoriesRepoHeaderProps) {
	/** 上游同步计数 */
	const counts = useMemo(() => syncCounts(repo.sync), [repo.sync]);

	/** 键盘 Enter/Space 切换展开 */
	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				onToggle(repo.rootKey);
			}
		},
		[onToggle, repo.rootKey],
	);

	return (
		<div
			className="ref-scmv-repos-repo-head"
			role="button"
			tabIndex={0}
			aria-expanded={expanded}
			title={repo.name}
			onClick={() => onToggle(repo.rootKey)}
			onKeyDown={handleKeyDown}
		>
			<span className="ref-scmv-repos-repo-twistie">
				<IconChevron className={`ref-scmv-repos-twistie${expanded ? '' : ' is-collapsed'}`} />
			</span>
			<IconGitSCM className="ref-scmv-repos-repo-icon" />
			<span className="ref-scmv-repos-repo-name">{repo.name}</span>
			<span className="ref-scmv-repos-repo-branch">{repo.branch || '—'}</span>
			{counts ? (
				<span className="ref-scmv-repos-sync">
					{counts.behind > 0 ? (
						<span className="ref-scmv-repos-sync-behind">↓{counts.behind}</span>
					) : null}
					{counts.ahead > 0 ? (
						<span className="ref-scmv-repos-sync-ahead">↑{counts.ahead}</span>
					) : null}
				</span>
			) : null}
			{typeof repo.totalChanges === 'number' && repo.totalChanges > 0 ? (
				<span className="ref-scmv-repos-repo-count">{repo.totalChanges}</span>
			) : null}
			{onRefresh ? (
				<button
					type="button"
					className="ref-scmv-repos-repo-refresh"
					title={refreshLabel}
					aria-label={refreshLabel}
					onClick={(event) => {
						event.stopPropagation();
						onRefresh(repo.rootKey);
					}}
				>
					<IconRefresh />
				</button>
			) : null}
		</div>
	);
}
