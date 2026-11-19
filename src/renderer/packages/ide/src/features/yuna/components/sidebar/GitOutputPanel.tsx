/**
 * Git 日志面板：常驻 SCM 视图底部的命令日志流，
 * 追加展示每条 git 命令的回显、耗时、退出码与错误输出，失败条目高亮并可一键清除。
 * 数据来自主进程 yuna-shell:gitCommand 推送与 git:logTail 历史补齐。
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { TFunction } from '../../i18n';
import { ScmCodicon } from './scm/ScmCodicon';
import {
	mergeGitLogLines,
	resetGitCommandLog,
	useGitCommandLog,
} from '../../hooks/useGitCommandLog';

type Shell = NonNullable<Window['yunaShell']>;

/** Git 日志面板入参 */
export interface GitOutputPanelProps {
	shell: Shell | undefined;
	/** 目标仓库根键 */
	rootKey: string;
	/** 文案函数 */
	t: TFunction;
	/** 面板是否展开 */
	expanded: boolean;
	/** 切换展开态 */
	onToggle: () => void;
}

/** 时间戳格式化为 HH:MM:SS */
function formatTime(timestamp: number): string {
	const d = new Date(timestamp);
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Git 日志面板组件 */
export const GitOutputPanel: React.FC<GitOutputPanelProps> = ({ shell, rootKey, t, expanded, onToggle }) => {
	// info 订阅 store 仅用于在日志变更时触发重渲；条目本身每次渲染现取（上限 500 条，拷贝成本可忽略）
	const { getLines, version } = useGitCommandLog();
	const scrollRef = useRef<HTMLDivElement | null>(null);
	const lines = getLines(rootKey);

	/** 挂载/展开时从主进程补齐历史日志（与实时流按时间戳去重合并） */
	useEffect(() => {
		if (!shell || !expanded) {
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const r = (await shell.invoke('git:logTail', rootKey, 500)) as {
					ok?: boolean;
					entries?: Array<Record<string, unknown>>;
				};
				if (cancelled || !r?.ok || !Array.isArray(r.entries)) {
					return;
				}
				mergeGitLogLines(
					r.entries as Parameters<typeof mergeGitLogLines>[0],
				);
			} catch {
				// 历史日志补齐失败不影响实时流
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [shell, rootKey, expanded]);

	/** 展开态下新条目到达时自动滚动到底 */
	useEffect(() => {
		if (!expanded) {
			return;
		}
		const el = scrollRef.current;
		if (el) {
			el.scrollTop = el.scrollHeight;
		}
	}, [expanded, lines.length, version]);

	/** 清空日志（主进程缓冲与渲染层 store 同步清空） */
	const handleClear = useCallback(() => {
		resetGitCommandLog(rootKey);
		void shell?.invoke('git:logClear', rootKey);
	}, [shell, rootKey]);

	const failedCount = useMemo(() => lines.filter((l) => !l.ok).length, [lines]);

	return (
		<div className={`ref-git-output${expanded ? ' ref-git-output--expanded' : ''}`} data-testid="git-output-panel">
			<button
				type="button"
				className="ref-git-output__bar"
				onClick={onToggle}
				aria-expanded={expanded}
				data-testid="git-output-toggle"
			>
				<span className="ref-git-output__title">{t('scm.gitLogTitle')}</span>
				<span className="ref-git-output__meta">
					{failedCount > 0 ? t('scm.gitLogFailedCount', { count: failedCount }) : t('scm.gitLogCount', { count: lines.length })}
				</span>
				<span className="ref-git-output__chev" aria-hidden="true">{expanded ? '▾' : '▸'}</span>
			</button>
			{expanded ? (
				<>
					<div className="ref-git-output__toolbar">
						<button
							type="button"
							className="ref-git-output__clear"
							onClick={handleClear}
							disabled={lines.length === 0}
							title={t('scm.gitLogClear')}
							aria-label={t('scm.gitLogClear')}
							data-testid="git-output-clear"
						>
							<ScmCodicon name="close" />
						</button>
					</div>
					<div className="ref-git-output__body" ref={scrollRef} data-testid="git-output-body">
						{lines.length === 0 ? (
							<div className="ref-git-output__empty">{t('scm.gitLogEmpty')}</div>
						) : (
							lines.map((line, index) => (
								<div
									key={`${line.timestamp}-${index}`}
									className="ref-git-output__line"
								>
									<div className="ref-git-output__cmd">
										<span className="ref-git-output__time">{formatTime(line.timestamp)}</span>
										<span className="ref-git-output__text">{line.command}</span>
										<span className="ref-git-output__dur">{t('scm.gitLogDuration', { ms: line.durationMs })}</span>
										{line.ok ? null : (
											<span className="ref-git-output__code">
												{t('scm.gitLogExitCode', { code: line.exitCode ?? '-' })}
											</span>
										)}
									</div>
									{line.stderr ? (
										<pre className="ref-git-output__stderr">{line.stderr}</pre>
									) : null}
									{!line.ok && line.errorCode ? (
										<div className="ref-git-output__codeName">{line.errorCode}</div>
									) : null}
								</div>
							))
						)}
					</div>
				</>
			) : null}
		</div>
	);
};
