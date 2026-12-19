import { useCallback, useRef, useState } from 'react';
import type { TFunction } from '../i18n';
import { notifyScmError, type GitFailurePayload } from './useScmErrorToast';
import type { ScmCommitOptions } from './useScmWriteActions';

type Shell = NonNullable<Window['yunaShell']>;

/** 参考根 git 写操作统一失败响应（主进程结构化错误） */
type GitRunResult = GitFailurePayload & { ok?: boolean; isRepo?: boolean };

export type UseReferenceGitActionsParams = {
	shell: Shell | undefined;
	t: TFunction;
	/** 写操作成功后的参考根状态刷新（透传 useGitIntegration.refreshReferenceStatus） */
	refreshStatus: (rootKey: string) => void | Promise<unknown>;
};

export type UseReferenceGitActionsResult = {
	/** 每个 rootKey 的写操作进行中标记（组内全部按钮 loading 防重复提交） */
	busyByRoot: Record<string, boolean>;
	/** 待确认危险操作（rootKey 定位所属组弹窗；null = 无） */
	pendingDanger: ReferencePendingDanger | null;
	/** 执行挂起的危险操作（完成后清除挂起态） */
	confirmDanger: () => Promise<void>;
	/** 取消挂起的危险操作（不执行） */
	cancelDanger: () => void;
	/** 暂存全部变更（git add -A） */
	stageAll: (rootKey: string) => Promise<boolean>;
	/** 取消暂存全部（git reset HEAD；rootKey 透传多根通道） */
	unstageAll: (rootKey: string) => Promise<boolean>;
	/** 单文件暂存（SCM 行内操作；新写通道以最后参数承载 rootKey） */
	stageFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 单文件取消暂存 */
	unstage: (rootKey: string, rel: string) => Promise<boolean>;
	/** 批量暂存（多选；单次 busy 内顺序执行） */
	stageFiles: (rootKey: string, rels: readonly string[]) => Promise<boolean>;
	/** 批量取消暂存（多选；单次 busy 内顺序执行） */
	unstageFiles: (rootKey: string, rels: readonly string[]) => Promise<boolean>;
	/** 单文件丢弃工作区更改 */
	discardFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 目录级丢弃（checkout 恢复已跟踪 + clean 清理未跟踪） */
	discardFolder: (rootKey: string, rel: string) => Promise<boolean>;
	/** 提交：includeUnstaged 时先暂存全部，否则校验暂存区非空；options 承载 amend/signoff 等开关 */
	commit: (rootKey: string, message: string, includeUnstaged: boolean, options?: ScmCommitOptions) => Promise<boolean>;
	/** 推送（有上游直推，无上游按当前分支建立上游后推送） */
	push: (rootKey: string) => Promise<boolean>;
	/** 同步更改（pull → push，同口径码管理视图 sync 语义） */
	sync: (rootKey: string) => Promise<boolean>;
	/** 拉取（要求已建立上游） */
	pull: (rootKey: string) => Promise<boolean>;
	/** 抓取全部远端 */
	fetch: (rootKey: string) => Promise<boolean>;
	/** 储藏工作区更改（message 为空串时由 git 生成默认储藏信息） */
	stash: (rootKey: string, message?: string) => Promise<boolean>;
	/** stash 列表（index 为 pop/drop 所需序号） */
	stashList: (rootKey: string) => Promise<GitRunResult & { items?: Array<{ index: number; ref: string; date: string; message: string }> } | null>;
	/** 弹出指定 stash */
	stashPop: (rootKey: string, index: number) => Promise<boolean>;
	/** 丢弃指定 stash（危险操作：先挂起确认，label 供确认文案展示） */
	stashDrop: (rootKey: string, index: number, label?: string) => void;
	/** 撤销上次提交（危险操作：先挂起确认；成功后经 onUndone 回传被撤销提交信息供回填） */
	undoCommit: (rootKey: string, onUndone?: (commitMessage: string) => void) => void;
	/** 本地分支列表（当前分支置顶语义由主进程排序保证） */
	listBranches: (rootKey: string) => Promise<{ branches: string[]; current: string } | null>;
	/** 切换分支 */
	checkoutBranch: (rootKey: string, name: string) => Promise<boolean>;
	/** 切换远程分支（已有跟踪本地分支则切本地，否则建立本地跟踪分支） */
	checkoutRemoteBranch: (rootKey: string, name: string) => Promise<boolean>;
	/** 中止指定根运行中的 git 命令（提交进行中「取消」） */
	abort: (rootKey: string) => Promise<boolean>;
};

/** 待确认的危险操作（title/body 供确认弹窗展示；rootKey 定位所属组弹窗） */
export interface ReferencePendingDanger {
	/** 危险操作归属的参考根 */
	rootKey: string;
	/** 确认弹窗标题 */
	title: string;
	/** 确认弹窗正文 */
	body: string;
	/** 原执行闭包 */
	run: () => Promise<unknown>;
}

/**
 * 参考项目 SCM 写操作的「按 rootKey 调 gitRpc」薄封装。
 *
 * 主进程 gitRpc 全部 action 已支持可选 rootKey（取参位置与 action 一一对应）：
 * status/listBranches/hasStaged/stageAll/remoteInfo/push = args[0]；
 * commit/checkoutBranch/createBranch = args[1]；pushSetUpstream = payload.rootKey。
 * 参考根非 git 仓库时主进程返回 { ok: true, isRepo: false } 降级，此处统一视为失败并提示。
 * 失败统一走带动作按钮的 SCM 错误提示（可打开 Git 日志与本次命令输出）。
 */
export function useReferenceGitActions(params: UseReferenceGitActionsParams): UseReferenceGitActionsResult {
	const { shell, t, refreshStatus } = params;
	// 每个 rootKey 的请求进行中标记（setState 前置判重防重复提交）
	const [busyByRoot, setBusyByRoot] = useState<Record<string, boolean>>({});
	// 待确认危险操作（stashDrop/undoCommit；null = 无）
	const [pendingDanger, setPendingDanger] = useState<ReferencePendingDanger | null>(null);
	// busy 快照 ref：异步流程内读取最新值，规避闭包旧值
	const busyRef = useRef<Record<string, boolean>>({});
	busyRef.current = busyByRoot;
	// info 用户主动取消标记：中止触发的中止不弹错误提示
	const abortedRef = useRef(false);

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
		abortedRef.current = false;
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

	/** 统一失败处理：走带动作按钮的 SCM 错误提示，并刷新该根状态 */
	const failWith = useCallback(
		(rootKey: string, result: GitRunResult | undefined, fallback: string): boolean => {
			// info 主动取消导致的中止不报错
			if (!abortedRef.current) {
				notifyScmError({
					...(result ?? {}),
					message: result?.message ?? result?.detail ?? fallback,
					rootKey,
				});
			}
			void refreshStatus(rootKey);
			return false;
		},
		[refreshStatus]
	);

	/** 暂存全部变更（含 untracked；非 git 仓库根返回失败提示） */
	const stageAll = useCallback(
		async (rootKey: string): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				const r = (await shell.invoke('git:stageAll', rootKey)) as GitRunResult;
				if (r?.isRepo === false) {
					return failWith(rootKey, r, t('app.scmNotARepo'));
				}
				if (r?.ok !== true) {
					return failWith(rootKey, r, t('app.commitGenericError'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, t('app.commitGenericError'));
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
				const r = (await shell.invoke(action, ...args, rootKey)) as GitRunResult;
				if (r?.isRepo === false) {
					return failWith(rootKey, r, t('app.scmNotARepo'));
				}
				if (r?.ok !== true) {
					return failWith(rootKey, r, fallback);
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, fallback);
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

	/**
	 * 带 busy 门的原始响应执行（需要读取响应字段的动作用：如 undoCommit 回传 commitMessage）。
	 * 成功返回原始响应，失败/被门拦截返回 null（失败提示与状态刷新已由内部完成）。
	 */
	const executeForResult = useCallback(
		async (rootKey: string, action: string, fallback: string, ...args: unknown[]): Promise<GitRunResult | null> => {
			if (!shell || !beginBusy(rootKey)) {
				return null;
			}
			try {
				const r = (await shell.invoke(action, ...args, rootKey)) as GitRunResult;
				if (r?.isRepo === false) {
					failWith(rootKey, r, t('app.scmNotARepo'));
					return null;
				}
				if (r?.ok !== true) {
					failWith(rootKey, r, fallback);
					return null;
				}
				await refreshStatus(rootKey);
				return r;
			} catch (e) {
				failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, fallback);
				return null;
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, refreshStatus, t],
	);

	/** 危险操作确认：执行挂起的 run（busy 语义由闭包内执行器承载），完成后清除挂起态 */
	const confirmDanger = useCallback(async () => {
		const danger = pendingDanger;
		if (!danger) {
			return;
		}
		try {
			await danger.run();
		} finally {
			setPendingDanger(null);
		}
	}, [pendingDanger]);

	/** 危险操作取消：丢弃挂起态（不执行） */
	const cancelDanger = useCallback(() => setPendingDanger(null), []);

	/** 单文件暂存 */
	const stageFile = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:stageFile', rel), [runFileAction]);

	/** 单文件取消暂存 */
	const unstage = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:unstage', rel), [runFileAction]);

	/** 取消暂存全部（git:unstage 空路径 = 整仓 reset HEAD，与主组 unstageAll 同语义） */
	const unstageAll = useCallback((rootKey: string) => runFileAction(rootKey, 'git:unstage', ''), [runFileAction]);

	/** 批量暂存（多选）：单次 busy 内顺序执行，避免 N 次并发 IPC 与 busy 门失效 */
	const stageFiles = useCallback(
		async (rootKey: string, rels: readonly string[]): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				for (const rel of rels) {
					const r = (await shell.invoke('git:stageFile', rel, rootKey)) as GitRunResult;
					if (r?.isRepo === false) {
						return failWith(rootKey, r, t('app.scmNotARepo'));
					}
					if (r?.ok !== true) {
						return failWith(rootKey, r, t('app.commitGenericError'));
					}
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, t('app.commitGenericError'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 批量取消暂存（多选）：单次 busy 内顺序执行 */
	const unstageFiles = useCallback(
		async (rootKey: string, rels: readonly string[]): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				for (const rel of rels) {
					const r = (await shell.invoke('git:unstage', rel, rootKey)) as GitRunResult;
					if (r?.isRepo === false) {
						return failWith(rootKey, r, t('app.scmNotARepo'));
					}
					if (r?.ok !== true) {
						return failWith(rootKey, r, t('app.commitGenericError'));
					}
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, t('app.commitGenericError'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 单文件丢弃工作区更改 */
	const discardFile = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:clean', rel, false), [runFileAction]);

	/** 目录级丢弃（checkout 恢复已跟踪 + clean 清理未跟踪），dir 标记透传主进程组合执行 */
	const discardFolder = useCallback((rootKey: string, rel: string) => runFileAction(rootKey, 'git:clean', rel, false, 'dir'), [runFileAction]);

	/** 提交：includeUnstaged 时先暂存全部，否则校验暂存区非空；options 承载 amend/signoff 等开关 */
	const commit = useCallback(
		async (rootKey: string, message: string, includeUnstaged: boolean, options?: ScmCommitOptions): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			const trimmed = message.trim();
			// info 修补上次提交允许消息留空（沿用原提交信息），其余场景空消息直接短路
			if (!trimmed && options?.amend !== true) {
				endBusy(rootKey);
				return false;
			}
			try {
				if (includeUnstaged) {
					const stage = (await shell.invoke('git:stageAll', rootKey)) as GitRunResult;
					if (stage?.isRepo === false) {
						return failWith(rootKey, stage, t('app.scmNotARepo'));
					}
					if (stage?.ok !== true) {
						return failWith(rootKey, stage, t('app.commitGenericError'));
					}
				} else if (options?.amend !== true) {
					const probe = (await shell.invoke('git:hasStaged', rootKey)) as GitRunResult & { hasStaged?: boolean };
					if (probe?.isRepo === false) {
						return failWith(rootKey, probe, t('app.scmNotARepo'));
					}
					if (probe?.ok !== true) {
						return failWith(rootKey, probe, t('app.commitGenericError'));
					}
					if (!probe.hasStaged) {
						return failWith(rootKey, undefined, t('app.commitNothingStaged'));
					}
				}
				const r = (await shell.invoke('git:commit', trimmed, options ?? {}, rootKey)) as GitRunResult;
				if (r?.ok !== true) {
					return failWith(rootKey, r, t('app.commitGenericError'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, t('app.commitGenericError'));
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
				const remote = (await shell.invoke('git:remoteInfo', rootKey)) as GitRunResult & {
					branch?: string;
					hasUpstream?: boolean;
				};
				if (remote?.isRepo === false) {
					return failWith(rootKey, remote, t('app.scmNotARepo'));
				}
				if (remote?.ok !== true) {
					return failWith(rootKey, remote, t('app.pushFailed'));
				}
				const branch = remote.branch ?? '';
				let pushResult: GitRunResult | undefined;
				if (remote.hasUpstream) {
					pushResult = (await shell.invoke('git:push', rootKey)) as GitRunResult;
				} else if (branch) {
					pushResult = (await shell.invoke('git:pushSetUpstream', { branch, rootKey })) as GitRunResult;
				} else {
					pushResult = (await shell.invoke('git:push', rootKey)) as GitRunResult;
				}
				if (pushResult?.ok !== true) {
					return failWith(rootKey, pushResult, t('app.pushFailed'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, t('app.pushFailed'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 拉取/抓取（无额外参数的同步动作统一走单文件执行器） */
	const pull = useCallback((rootKey: string) => runFileAction(rootKey, 'git:pull'), [runFileAction]);
	const fetchRef = useCallback((rootKey: string) => runFileAction(rootKey, 'git:fetch'), [runFileAction]);
	/** 储藏工作区更改（可选消息透传 git stash，空串走默认信息） */
	const stashRef = useCallback(
		(rootKey: string, message?: string) => runFileAction(rootKey, 'git:stash', message ?? ''),
		[runFileAction]
	);

	/** stash 列表（只读查询，不占 busy；index 为 pop/drop 所需序号） */
	const stashList = useCallback(
		async (rootKey: string): Promise<GitRunResult & { items?: Array<{ index: number; ref: string; date: string; message: string }> } | null> => {
			if (!shell) {
				return null;
			}
			try {
				const r = (await shell.invoke('git:stashList', rootKey)) as GitRunResult & {
					items?: Array<{ index: number; ref: string; date: string; message: string }>;
				};
				return r ?? null;
			} catch {
				return null;
			}
		},
		[shell]
	);

	/** 弹出指定 stash（rootKey 透传多根通道） */
	const stashPop = useCallback((rootKey: string, index: number) => runFileAction(rootKey, 'git:stashPop', index), [runFileAction]);

	/** 丢弃指定 stash（危险操作：先挂起确认，label 供确认文案展示） */
	const stashDrop = useCallback(
		(rootKey: string, index: number, label?: string) =>
			setPendingDanger({
				rootKey,
				title: t('scm.stashDropConfirmTitle'),
				body: t('scm.stashDropConfirmBody', { message: label ?? `@{${index}}` }),
				run: () => runFileActionWithMsg(rootKey, 'git:stashDrop', t('app.commitGenericError'), index),
			}),
		[t, runFileActionWithMsg]
	);

	/**
	 * 撤销上次提交（危险操作：先挂起确认）。
	 * info 确认执行成功后经 onUndone 回传被撤销提交信息（空串表示后端未带回，前端跳过回填）。
	 */
	const undoCommit = useCallback(
		(rootKey: string, onUndone?: (commitMessage: string) => void) =>
			setPendingDanger({
				rootKey,
				title: t('scm.undoCommitConfirmTitle'),
				body: t('scm.undoCommitConfirmBody'),
				run: async () => {
					const r = await executeForResult(rootKey, 'git:undoCommit', t('app.commitGenericError'));
					const payload = r as (GitRunResult & { commitMessage?: string }) | null;
					const msg = payload && typeof payload.commitMessage === 'string' ? payload.commitMessage : '';
					if (msg.trim()) {
						onUndone?.(msg);
					}
				},
			}),
		[t, executeForResult]
	);

	/** 同步更改（pull → push，同口径码管理视图 sync 语义；任一步失败即中断并提示） */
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
			const r = (await shell.invoke('git:listBranches', rootKey)) as GitRunResult & {
				branches?: string[];
				current?: string;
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
				const r = (await shell.invoke('git:checkoutBranch', name, rootKey)) as GitRunResult;
				if (r?.isRepo === false) {
					return failWith(rootKey, r, t('app.scmNotARepo'));
				}
				if (r?.ok !== true) {
					return failWith(rootKey, r, t('app.commitGenericError'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, t('app.commitGenericError'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 切换远程分支（成功后刷新该根状态与分支徽标） */
	const checkoutRemoteBranch = useCallback(
		async (rootKey: string, name: string): Promise<boolean> => {
			if (!shell || !beginBusy(rootKey)) {
				return false;
			}
			try {
				const r = (await shell.invoke('git:checkoutRemoteBranch', name, rootKey)) as GitRunResult;
				if (r?.isRepo === false) {
					return failWith(rootKey, r, t('app.scmNotARepo'));
				}
				if (r?.ok !== true) {
					return failWith(rootKey, r, t('app.commitGenericError'));
				}
				await refreshStatus(rootKey);
				return true;
			} catch (e) {
				return failWith(rootKey, { error: e instanceof Error ? e.message : String(e) }, t('app.commitGenericError'));
			} finally {
				endBusy(rootKey);
			}
		},
		[shell, beginBusy, endBusy, failWith, t, refreshStatus]
	);

	/** 中止指定根运行中的 git 命令（提交进行中「取消」） */
	const abort = useCallback(
		async (rootKey: string): Promise<boolean> => {
			if (!shell) {
				return false;
			}
			abortedRef.current = true;
			const r = (await shell.invoke('git:abortCommand', rootKey)) as { ok?: boolean };
			if (r?.ok !== true) {
				// info 无可中止命令：复位标记，避免影响后续正常报错
				abortedRef.current = false;
			}
			return r?.ok === true;
		},
		[shell]
	);

	return {
		busyByRoot,
		pendingDanger,
		confirmDanger,
		cancelDanger,
		abort,
		stageAll,
		unstageAll,
		stageFile,
		unstage,
		stageFiles,
		unstageFiles,
		discardFile,
		discardFolder,
		commit,
		push,
		sync,
		pull,
		fetch: fetchRef,
		stash: stashRef,
		stashList,
		stashPop,
		stashDrop,
		undoCommit,
		listBranches,
		checkoutBranch,
		checkoutRemoteBranch,
	};
}
