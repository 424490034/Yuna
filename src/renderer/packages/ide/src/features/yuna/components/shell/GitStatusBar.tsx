/**
 * Git 状态栏：常驻工作区底部的轻量状态条，展示当前分支与领先/落后计数，
 * 同步进行中显示旋转指示；点击分支可唤起同步（拉取后推送），
 * 与源代码管理视图共用同一 git: 通道，不重复请求分支列表。
 */
import { useCallback, useEffect, useState } from 'react';
import type { TFunction } from '../../i18n';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';

type Shell = NonNullable<Window['yunaShell']>;

/** 同步状态（主进程 git:syncStatus 返回结构） */
interface SyncStatus {
	/** 当前分支（分离 HEAD 时为短 hash） */
	branch: string;
	/** 是否已建立上游 */
	hasUpstream: boolean;
	/** 本地领先提交数 */
	ahead: number;
	/** 本地落后提交数 */
	behind: number;
}

/** 状态栏入参 */
export interface GitStatusBarProps {
	shell: Shell | undefined;
	t: TFunction;
	/** 工作区（缺省不展示） */
	workspace: string | null | undefined;
	/** 触发的同步动作（复用源代码管理视图的 sync 写操作） */
	onSync: () => void;
	/** 数据刷新信号（Git 状态变更时自增，驱动重新拉取同步状态） */
	refreshToken: number;
}

/** 状态栏轮询间隔（ms）：远端领先/落后需周期刷新，保持轻量低频 */
const POLL_MS = 60_000;

/** Git 状态栏组件 */
export const GitStatusBar: React.FC<GitStatusBarProps> = ({ shell, t, workspace, onSync, refreshToken }) => {
	const [status, setStatus] = useState<SyncStatus | null>(null);
	// 该根是否处于同步动作中（进度指示：pull/push 均为同步组成部分）
	const isRunning = useGitOperationRunning('main');
	const isSyncing = isRunning('sync') || isRunning('pull') || isRunning('push');

	/** 拉取同步状态（失败静默：状态栏为辅助信息，不打扰用户） */
	const load = useCallback(async () => {
		if (!shell || !workspace) {
			setStatus(null);
			return;
		}
		try {
			const r = (await shell.invoke('git:syncStatus', 'main')) as {
				ok?: boolean;
				branch?: string;
				hasUpstream?: boolean;
				ahead?: number;
				behind?: number;
			};
			if (!r?.ok) {
				setStatus(null);
				return;
			}
			setStatus({
				branch: r.branch ?? '',
				hasUpstream: r.hasUpstream === true,
				ahead: r.ahead ?? 0,
				behind: r.behind ?? 0,
			});
		} catch {
			setStatus(null);
		}
	}, [shell, workspace]);

	// 挂载、工作区切换、刷新信号变化时立即拉取；其余时间低频轮询
	useEffect(() => {
		void load();
		if (!shell || !workspace) {
			return;
		}
		const timer = window.setInterval(() => void load(), POLL_MS);
		return () => window.clearInterval(timer);
	}, [load, shell, workspace, refreshToken]);

	if (!shell || !workspace || !status || !status.branch) {
		return null;
	}

	return (
		<div className="ref-git-statusbar" data-testid="git-statusbar">
			<button
				type="button"
				className="ref-git-statusbar__branch"
				title={t('scm.sync')}
				disabled={isSyncing}
				onClick={onSync}
			>
				{isSyncing ? <span className="ref-scm-spin" /> : null}
				<span className="ref-git-statusbar__branchName">{status.branch}</span>
			</button>
			{status.behind > 0 ? (
				<span className="ref-git-statusbar__count ref-git-statusbar__count--behind" title={t('scm.sync')}>
					↓{status.behind}
				</span>
			) : null}
			{status.ahead > 0 ? (
				<span className="ref-git-statusbar__count ref-git-statusbar__count--ahead" title={t('scm.push')}>
					↑{status.ahead}
				</span>
			) : null}
			{status.hasUpstream ? null : <span className="ref-git-statusbar__noUpstream">{t('scm.errNoUpstream')}</span>}
		</div>
	);
};
