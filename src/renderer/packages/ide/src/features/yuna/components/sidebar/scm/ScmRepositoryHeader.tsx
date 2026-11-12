/**
 * SCM 仓库头：折叠开关、仓库名与变更计数、分支/刷新/提交/同步/更多操作。
 *
 * 头部整行可点击切换折叠，行内动作按钮阻止冒泡并各自触发回调。
 */

import {
	useCallback,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
} from 'react';
import { useI18n, type TFunction } from '../../../i18n';
import { ScmCodicon } from './ScmCodicon';
import type { ScmRepositoryModel, ScmSyncSummary } from './types';

/** 仓库头组件属性 */
export interface ScmRepositoryHeaderProps {
	/** 仓库视图模型 */
	model: ScmRepositoryModel;
	/** 是否已折叠 */
	collapsed: boolean;
	/** 切换折叠 */
	onToggle(): void;
	/** 刷新仓库状态 */
	onRefresh(): void;
	/** 打开更多操作菜单 */
	onMore(event: ReactMouseEvent): void;
	/** 检出分支 */
	onCheckoutBranch(): void;
	/** 同步上游 */
	onSync(): void;
	/** 触发主提交动作 */
	onCommitPrimary(): void;
	/** 是否有操作进行中 */
	busy: boolean;
	/** 同步是否进行中 */
	syncRunning?: boolean;
	/** 提交按钮文案 */
	commitLabel: string;
}

/** 拆分上游引用为远端与分支名 */
function splitUpstream(upstream: string, branch: string): { remote: string; branch: string } {
	const index = upstream.indexOf('/');
	if (index <= 0) {
		return { remote: upstream, branch };
	}
	return { remote: upstream.slice(0, index), branch: upstream.slice(index + 1) };
}

/** 按领先/落后数量选择同步提示文案 */
function syncTooltip(t: TFunction, sync: ScmSyncSummary, branch: string): string {
	const parts = splitUpstream(sync.upstream, branch);
	if (sync.ahead > 0 && sync.behind > 0) {
		return t('scm.tooltip.sync.pullPush', {
			remote: parts.remote,
			branch: parts.branch,
			ahead: sync.ahead,
			behind: sync.behind,
		});
	}
	if (sync.behind > 0) {
		return t('scm.tooltip.sync.pull', {
			remote: parts.remote,
			branch: parts.branch,
			count: sync.behind,
		});
	}
	return t('scm.tooltip.sync.push', {
		remote: parts.remote,
		branch: parts.branch,
		count: sync.ahead,
	});
}

/** SCM 仓库头 */
export function ScmRepositoryHeader({
	model,
	collapsed,
	onToggle,
	onRefresh,
	onMore,
	onCheckoutBranch,
	onSync,
	onCommitPrimary,
	busy,
	syncRunning = false,
	commitLabel,
}: ScmRepositoryHeaderProps) {
	const { t } = useI18n();
	/** 分支展示名（分离头指针回退为短横线） */
	const branchLabel = model.branch || '—';
	/** 是否展示领先/落后计数 */
	const showSyncCount = model.sync.hasUpstream && (model.sync.ahead > 0 || model.sync.behind > 0);
	/** 同步按钮禁用态 */
	const syncDisabled = !model.sync.hasUpstream || busy;
	/** 键盘 Enter/Space 切换折叠 */
	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				onToggle();
			}
		},
		[onToggle],
	);

	return (
		<div
			className={`ref-scmv-repo-head${collapsed ? ' is-collapsed' : ''}`}
			role="button"
			tabIndex={0}
			aria-expanded={!collapsed}
			title={model.name}
			onClick={onToggle}
			onKeyDown={handleKeyDown}
		>
			<span className="ref-scmv-repo-twistie">
				<ScmCodicon name="chevronDown" className={`ref-scmv-twistie${collapsed ? ' is-collapsed' : ''}`} />
			</span>
			<ScmCodicon name="repo" className="ref-scmv-repo-icon" />
			<span className="ref-scmv-repo-name">{model.name}</span>
			{model.totalChanges > 0 ? (
				<span className="ref-scmv-repo-count">{model.totalChanges}</span>
			) : null}
			<div className="ref-scmv-repo-actions">
				<button
					type="button"
					className="ref-scmv-repo-branch"
					title={t('scm.tooltip.branch', { branch: branchLabel })}
					disabled={!model.isRepo}
					onClick={(event) => {
						// 行内动作不触发整行折叠
						event.stopPropagation();
						onCheckoutBranch();
					}}
				>
					{branchLabel}
				</button>
				<button
					type="button"
					className="ref-scmv-repo-action"
					title={t('scm.action.refresh')}
					aria-label={t('scm.action.refresh')}
					onClick={(event) => {
						// 行内动作不触发整行折叠
						event.stopPropagation();
						onRefresh();
					}}
				>
					<ScmCodicon name="refresh" />
				</button>
				<button
					type="button"
					className="ref-scmv-repo-commit"
					title={commitLabel}
					disabled={busy || model.totalChanges === 0}
					aria-busy={busy || undefined}
					onClick={(event) => {
						// 行内动作不触发整行折叠
						event.stopPropagation();
						onCommitPrimary();
					}}
				>
					{busy ? <span className="ref-scmv-spin" aria-hidden="true" /> : null}
					<span className="ref-scmv-repo-commit-label">{commitLabel}</span>
				</button>
				<div className="ref-scmv-sync-area">
					{showSyncCount ? (
						<span className="ref-scmv-sync-count">
							{model.sync.behind > 0 ? (
								<span className="ref-scmv-sync-behind">↓{model.sync.behind}</span>
							) : null}
							{model.sync.ahead > 0 ? (
								<span className="ref-scmv-sync-ahead">↑{model.sync.ahead}</span>
							) : null}
						</span>
					) : null}
					<button
						type="button"
						className="ref-scmv-repo-action"
						title={syncTooltip(t, model.sync, model.branch)}
						aria-label={syncTooltip(t, model.sync, model.branch)}
						disabled={syncDisabled}
						aria-busy={syncRunning || undefined}
						onClick={(event) => {
							// 行内动作不触发整行折叠
							event.stopPropagation();
							onSync();
						}}
					>
						{syncRunning ? <span className="ref-scmv-spin" aria-hidden="true" /> : <ScmCodicon name="sync" />}
					</button>
				</div>
				<button
					type="button"
					className="ref-scmv-repo-more"
					title={t('scm.more')}
					aria-label={t('scm.more')}
					onClick={(event) => {
						// 行内动作不触发整行折叠
						event.stopPropagation();
						onMore(event);
					}}
				>
					<ScmCodicon name="ellipsis" />
				</button>
			</div>
		</div>
	);
}
