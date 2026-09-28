import { useCallback, useRef, useState } from 'react';
import type { TFunction } from '../i18n';

type Shell = NonNullable<Window['yunaShell']>;

export type UseReferenceGitActionsParams = {
	shell: Shell | undefined;
	t: TFunction;
	/** 操作失败提示（沿用 composer 错误 toast 通道） */
	notifyError: (msg: string) => void;
	/** 写操作成功后的参考根状态刷新（透传 useGitIntegration.refreshReferenceStatus） */
	refreshStatus: (rootKey: string) => void | Promise<unknown>;
};

export type UseReferenceGitActionsResult = {
	/** 每个 rootKey 的写操作进行中标记（组内全部按钮 loading 防重复提交） */
	busyByRoot: Record<string, boolean>;
	/** 暂存全部变更（git add -A） */
	stageAll: (rootKey: string) => Promise<boolean>;
	/** 单文件暂存（SCM 行内操作；新写通道以最后参数承载 rootKey） */
	stageFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 单文件取消暂存 */
	unstage: (rootKey: string, rel: string) => Promise<boolean>;
	/** 单文件丢弃工作区更改 */
	discardFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 目录级丢弃（checkout 恢复已跟踪 + clean 清理未跟踪） */
	discardFolder: (rootKey: string, rel: string) => Promise<boolean>;
	/** 提交：includeUnstaged 时先暂存全部，否则校验暂存区非空 */
	commit: (rootKey: string, message: string, includeUnstaged: boolean) => Promise<boolean>;
	/** 推送（有上游直推，无上游按当前分支建立上游后推送） */
	push: (rootKey: string) => Promise<boolean>;
	/** 同步更改（pull → push，同源码管理视图 sync 语义） */
	sync: (rootKey: string) => Promise<boolean>;
	/** 拉取（要求已建立上游） */
	pull: (rootKey: string) => Promise<boolean>;
	/** 抓取全部远端 */
	fetch: (rootKey: string) => Promise<boolean>;
	/** 暂存到储藏 */
	stash: (rootKey: string) => Promise<boolean>;
	/** 本地分支列表（当前分支置顶语义由主进程排序保证） */
	listBranches: (rootKey: string) => Promise<{ branches: string[]; current: string } | null>;
	/** 切换分支 */
	checkoutBranch: (rootKey: string, name: string) => Promise<boolean>;
};

/**
 * 参考项目 SCM 写操作的「按 rootKey 调 gitRpc」薄封装。
 *
 * 主进程 gitRpc 全部 action 已支持可选 rootKey（取参位置与 action 一一对应）：
 * status/listBranches/hasStaged/stageAll/remoteInfo/push = args[0]；
 * commit/checkoutBranch/createBranch = args[1]；pushSetUpstream = payload.rootKey。
 * 参考根非 git 仓库时主进程返回 { ok: true, isRepo: false } 降级，此处统一视为失败并提示。
 */
export function useReferenceGitActions(params: UseReferenceGitActionsParams): UseReferenceGitActionsResult {
	const { shell, t, notifyError, refreshStatus } = params;
	// 每个 rootKey 的请求进行中标记（setState 前置判重防重复提交）
	const [busyByRoot, setBusyByRoot] = useState<Record<string, boolean>>({});
	// busy 快照 ref：异步流程内读取最新值，规避闭包旧值
	const busyRef = useRef<Record<string, boolean>>({});
	busyRef.current = busyByRoot;

	/** 标记某根请求开始（已在进行中返回 false，调用方直接短路） */
	const beginBusy = useCallback((rootKey: string): boolean => {
		if (busyRef.current[rootKey]) {
			return false;
		}
		setBusyByRoot((prev) => ({ ...prev, [rootKey]: true }));
		busyRef.current = { ...busyRef.current, [rootKey]: true };
		return true;
	}, []);

	/** 标记某根请求结束 */
	const endBusy = useCallback((rootKey: string) => {
		setBusyByRoot((prev) => {
			if (!(rootKey in prev)) {
				return prev;
			}
			const next = { ...prev };
			delete next[rootKey];
			return next;
		});
		const nextSnapshot = { ...busyRef.current };
		delete nextSnapshot[rootKey];
		busyRef.current = nextSnapshot;
	}, []);

	/** 统一失败处理：提示并返回 false */
	const failWith = useCallback(
		(rootKey: string, err: string | undefined, fallback: string): boolean => {
			const msg = err ?? fallback;
			notifyError(msg);
			void refreshStatus(rootKey);
			return false;
		},
		[notifyError, refreshStatus]
	);

	/** 暂存全部变更（含 untracked；非 git 仓库根返回失败提示） */
	const stageAll = useCallback(
		async (rootKey: string): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				const r = (await shell.invoke('git:stageAll', rootKey)) as {
					ok?: boolean;
					isRepo?: boolean;
					error?: string;
				};
				if (r?.isRepo === false) {
					return failWith(rootKey, undefined, t('app.scmNotARepo'));
				}
				if (r?.ok !== true) {
					return failWith(rootKey, r?.error, t('app.commitGenericError'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, e instanceof Error ? e.message : String(e), t('app.commitGenericError'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 带自定义失败文案的动作执行（pull/fetch/stash 等同步动作复用） */
	const runFileActionWithMsg = useCallback(
		async (
			rootKey: string,
			action: string,
			fallback: string,
			...args: unknown[]
		): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				const r = (await shell.invoke(action, ...args, rootKey)) as {
					ok?: boolean;
					isRepo?: boolean;
					error?: string;
				};
				if (r?.isRepo === false) {
					return failWith(rootKey, undefined, t('app.scmNotARepo'));
				}
				if (r?.ok !== true) {
					return failWith(rootKey, r?.error, fallback);
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, e instanceof Error ? e.message : String(e), fallback);
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus],
	);

	/** 单文件 SCM 行操作统一执行：busy 门 + 失败提示 + 成功刷新（新写通道 rootKey 为最后字符串参数） */
	const runFileAction = useCallback(
		async (
			rootKey: string,
			action: string,
			...args: unknown[]
		): Promise<boolean> => {
			return runFileActionWithMsg(rootKey, action, t('app.commitGenericError'), ...args);
		},
		[runFileActionWithMsg, t],
	);

	/** 单文件暂存 */
	const stageFile = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:stageFile', rel), [runFileAction]);

	/** 单文件取消暂存 */
	const unstage = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:unstage', rel), [runFileAction]);

	/** 单文件丢弃工作区更改 */
	const discardFile = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:clean', rel, false), [runFileAction]);

	/** 目录级丢弃（checkout 恢复已跟踪 + clean 清理未跟踪），dir 标记透传主进程组合执行 */
	const discardFolder = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:clean', rel, false, 'dir'), [runFileAction]);

	/** 提交：includeUnstaged 时先暂存全部，否则校验暂存区非空（与主组提交流程同语义） */
	const commit = useCallback(
		async (rootKey: string, message: string, includeUnstaged: boolean): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			const trimmed = message.trim();
			if (!trimmed) {
				endBusy(rootKey);
				return false;
			}
			try {
				if (includeUnstaged) {
					const stage = (await shell.invoke('git:stageAll', rootKey)) as {
						ok?: boolean;
						isRepo?: boolean;
						error?: string;
					};
					if (stage?.isRepo === false) {
						return failWith(rootKey, undefined, t('app.scmNotARepo'));
					}
					if (stage?.ok !== true) {
						return failWith(rootKey, stage?.error, t('app.commitGenericError'));
					}
				} else {
					const probe = (await shell.invoke('git:hasStaged', rootKey)) as {
						ok?: boolean;
						isRepo?: boolean;
						hasStaged?: boolean;
						error?: string;
					};
					if (probe?.isRepo === false) {
						return failWith(rootKey, undefined, t('app.scmNotARepo'));
					}
					if (probe?.ok !== true) {
						return failWith(rootKey, probe?.error, t('app.commitGenericError'));
					}
					if (!probe.hasStaged) {
						return failWith(rootKey, undefined, t('app.commitNothingStaged'));
					}
				}
				const r = (await shell.invoke('git:commit', trimmed, rootKey)) as {
					ok?: boolean;
					error?: string;
				};
				if (r?.ok !== true) {
					return failWith(rootKey, r?.error, t('app.commitGenericError'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, e instanceof Error ? e.message : String(e), t('app.commitGenericError'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 推送：先查远端信息，有上游直推，无上游按当前分支建立上游（与主组 push 流程一致） */
	const push = useCallback(
		async (rootKey: string): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				const remote = (await shell.invoke('git:remoteInfo', rootKey)) as {
					ok?: boolean;
					isRepo?: boolean;
					branch?: string;
					hasUpstream?: boolean;
					error?: string;
				};
				if (remote?.isRepo === false) {
					return failWith(rootKey, undefined, t('app.scmNotARepo'));
				}
				if (remote?.ok !== true) {
					return failWith(rootKey, remote?.error, t('app.pushFailed'));
				}
				const branch = remote.branch ?? '';
				let pushResult: { ok?: boolean; error?: string } | undefined;
				if (remote.hasUpstream) {
					pushResult = (await shell.invoke('git:push', rootKey)) as { ok?: boolean; error?: string };
				} else if (branch) {
					pushResult = (await shell.invoke('git:pushSetUpstream', { branch, rootKey })) as {
						ok?: boolean;
						error?: string;
					};
				} else {
					pushResult = (await shell.invoke('git:push', rootKey)) as { ok?: boolean; error?: string };
				}
				if (pushResult?.ok !== true) {
					return failWith(rootKey, pushResult?.error, t('app.pushFailed'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, e instanceof Error ? e.message : String(e), t('app.pushFailed'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 拉取/抓取/储藏（无额外参数的同步动作统一走单文件执行器） */
	const pull = useCallback((rootKey: string) => runFileAction(rootKey, 'git:pull'), [runFileAction]);
	const fetchRef = useCallback((rootKey: string) => runFileAction(rootKey, 'git:fetch'), [runFileAction]);
	const stashRef = useCallback((rootKey: string) => runFileAction(rootKey, 'git:stash', ''), [runFileAction]);

	/** 同步更改（pull → push，同源码管理视图 sync 语义；任一步失败即中断并提示） */
	const sync = useCallback(
		async (rootKey: string): Promise<boolean> => {
			if (!(await pull(rootKey))) {
				return false;
			}
			return push(rootKey);
		},
		[pull, push],
	);

	/** 本地分支列表（非 git 仓库根返回 null，由调用方决定展示） */
	const listBranches = useCallback(
		async (rootKey: string): Promise<{ branches: string[]; current: string } | null> => {
			if (!shell) {
				return null;
			}
			const r = (await shell.invoke('git:listBranches', rootKey)) as {
				ok?: boolean;
				isRepo?: boolean;
				branches?: string[];
				current?: string;
				error?: string;
			};
			if (r?.ok !== true || !Array.isArray(r.branches)) {
				return null;
			}
			return { branches: r.branches, current: r.current ?? '' };
		},
		[shell]
	);

	/** 切换分支（成功后刷新该根状态与分支徽标） */
	const checkoutBranch = useCallback(
		async (rootKey: string, name: string): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				const r = (await shell.invoke('git:checkoutBranch', name, rootKey)) as {
					ok?: boolean;
					isRepo?: boolean;
					error?: string;
				};
				if (r?.isRepo === false) {
					return failWith(rootKey, undefined, t('app.scmNotARepo'));
				}
				if (r?.ok !== true) {
					return failWith(rootKey, r?.error, t('app.commitGenericError'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, e instanceof Error ? e.message : String(e), t('app.commitGenericError'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	return { busyByRoot, stageAll, stageFile, unstage, discardFile, discardFolder, commit, push, sync, pull, fetch: fetchRef, stash: stashRef, listBranches, checkoutBranch };
}
