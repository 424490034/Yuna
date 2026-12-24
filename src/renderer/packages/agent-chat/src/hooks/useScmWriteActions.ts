import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../i18n';
import { notifyScmError, type GitFailurePayload } from './useScmErrorToast';

type Shell = NonNullable<Window['yunaShell']>;

/** 仓库变更事件名（Graph 视图自动刷新信号） */
const REPOSITORY_CHANGED_EVENT = 'yuna:scm-repository-changed';

export type UseScmWriteActionsParams = {
	shell: Shell | undefined;
	t: TFunction;
	/** 目标根键（缺省主项目；参考组传入对应 rootKey） */
	rootKey?: string;
	/** 刷新主项目 git 状态（写操作收尾强制绕过快照门禁） */
	refreshGit: (options?: { force?: boolean }) => void | Promise<unknown>;
};

/** 危险操作确认文案（body 必填，标题/按钮/提示留给调用方按目标类型定制） */
export interface ScmDangerConfirmCopy {
	title?: string;
	body: string;
	okText?: string;
	hint?: string;
}

/** 待确认的危险操作（title/body 供确认弹窗展示；run 为原执行闭包） */
export interface ScmPendingDanger extends ScmDangerConfirmCopy {
	title: string;
	run: () => Promise<unknown>;
}

/** Git 写操作统一失败响应（主进程结构化错误） */
type GitRunResult = GitFailurePayload & { ok?: boolean };

/** 提交选项（amend = 修补上次提交，signoff = 追加署名，noVerify = 跳过钩子校验；均为一次性动作） */
export interface ScmCommitOptions {
	/** 修补上次提交（消息可留空沿用原信息） */
	amend?: boolean;
	/** 追加 Signed-off-by 署名行 */
	signoff?: boolean;
	/** 跳过提交钩子校验（--no-verify） */
	noVerify?: boolean;
	/** 提交全部：先暂存工作区与未跟踪更改再提交 */
	all?: boolean;
}

/**
 * SCM 写操作集合（暂存/取消暂存/丢弃/pull/fetch/提交/撤销提交/stash 系/分支管理）。
 * 每操作进行中置 busy（按钮 loading + 防重复），成功后 refreshGit 联动全量刷新；
 * 失败统一走带动作按钮的 SCM 错误提示（可打开 Git 日志与本次命令输出）。
 * 危险操作（discardFile/discardAll/undoCommit/stashDrop）先挂起 pendingDanger 待确认，
 * 由 UI 层确认弹窗经 confirmDanger/cancelDanger 收口。
 */
export function useScmWriteActions(params: UseScmWriteActionsParams) {
	const { shell, t, rootKey, refreshGit } = params;
	const [busy, setBusy] = useState(false);
	// 待确认危险操作（null = 无）
	const [pendingDanger, setPendingDanger] = useState<ScmPendingDanger | null>(null);
	// info 用户主动取消标记：中止触发的中止不弹错误提示
	const abortedRef = useRef(false);

	/** rootKey 参数：主进程契约（写操作组/commit 以字符串参数承载多根路由），主项目显式传 'main' */
	const rk = rootKey && rootKey !== 'main' ? rootKey : 'main';

	/** 统一执行：busy 门 + 失败错误提示 + 成功刷新 */
	const run = useCallback(
		async (fn: () => Promise<GitRunResult>): Promise<boolean> => {
			if (!shell || busy) {
				return false;
			}
			setBusy(true);
			try {
				const r = await fn();
				if (!r?.ok) {
					// info 主动取消导致的中止不报错
					if (!abortedRef.current) {
						notifyScmError({ ...r, rootKey: rk });
					}
					return false;
				}
				// info 写操作收尾强制刷新：提交/暂存后状态必须立即反映，不能被旧快照门禁挡住
				await refreshGit({ force: true });
				// info 写操作成功后广播仓库变更，Graph 视图据此自动刷新
				if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
					window.dispatchEvent(new CustomEvent(REPOSITORY_CHANGED_EVENT, { detail: { rootKey: rk } }));
				}
				return true;
			} finally {
				abortedRef.current = false;
				setBusy(false);
			}
		},
		[shell, busy, refreshGit, rk]
	);

	/** 中止当前 rootKey 上运行中的 git 命令（提交进行中「取消」） */
	const abort = useCallback(async (): Promise<boolean> => {
		if (!shell) {
			return false;
		}
		abortedRef.current = true;
		const r = (await shell.invoke('git:abortCommand', rk)) as { ok?: boolean };
		if (r?.ok !== true) {
			// info 无可中止命令：复位标记，避免影响后续正常报错
			abortedRef.current = false;
		}
		return r?.ok === true;
	}, [shell, rk]);

	/** 继续进行中的合并/变基/拣选/还原（主进程按操作状态选择命令） */
	const continueOperation = useCallback(
		() => run(() => shell!.invoke('git:continueOperation', rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 危险操作：中止进行中的合并/变基/拣选/还原（先挂起确认） */
	const abortOperation = useCallback(
		(copy: ScmDangerConfirmCopy) =>
			setPendingDanger({
				title: copy.title ?? t('scm.action.abortMerge'),
				body: copy.body,
				okText: copy.okText,
				hint: copy.hint,
				run: () => run(() => shell!.invoke('git:abortOperation', rk) as Promise<GitRunResult>),
			}),
		[t, run, shell, rk]
	);

	const stageFile = useCallback((rel: string) => run(() => shell!.invoke('git:stageFile', rel, rk) as Promise<GitRunResult>), [run, shell, rk]);
	const unstage = useCallback((rel: string) => run(() => shell!.invoke('git:unstage', rel, rk) as Promise<GitRunResult>), [run, shell, rk]);
	const unstageAll = useCallback(() => run(() => shell!.invoke('git:unstage', '', rk) as Promise<GitRunResult>), [run, shell, rk]);
	// 危险操作：先挂起待确认（带 i18n 文案与原执行闭包），不直接执行
	const discardFile = useCallback(
		(rel: string, copy?: ScmDangerConfirmCopy, skipConfirm?: boolean) => {
			const exec = () => run(() => shell!.invoke('git:clean', rel, false, rk) as Promise<GitRunResult>);
			if (skipConfirm) {
				return exec();
			}
			setPendingDanger({
				title: copy?.title ?? t('scm.discardConfirmTitle'),
				body: copy?.body ?? t('scm.discardConfirmFileBody', { file: rel }),
				okText: copy?.okText,
				hint: copy?.hint,
				run: exec,
			});
			return undefined;
		},
		[t, run, shell, rk]
	);
	// 危险操作：目录级丢弃（checkout 恢复已跟踪 + clean 清理未跟踪），同样先挂起确认
	const discardFolder = useCallback(
		(rel: string, copy?: ScmDangerConfirmCopy, skipConfirm?: boolean) => {
			const exec = () => run(() => shell!.invoke('git:clean', rel, false, 'dir', rk) as Promise<GitRunResult>);
			if (skipConfirm) {
				return exec();
			}
			setPendingDanger({
				title: copy?.title ?? t('scm.discardConfirmTitle'),
				body: copy?.body ?? t('scm.discardConfirmFileBody', { file: rel }),
				okText: copy?.okText,
				hint: copy?.hint,
				run: exec,
			});
			return undefined;
		},
		[t, run, shell, rk]
	);
	const discardAll = useCallback(
		(copy?: ScmDangerConfirmCopy, skipConfirm?: boolean) => {
			const exec = () => run(() => shell!.invoke('git:clean', '', true, rk) as Promise<GitRunResult>);
			if (skipConfirm) {
				return exec();
			}
			setPendingDanger({
				title: copy?.title ?? t('scm.discardConfirmTitle'),
				body: copy?.body ?? t('scm.discardConfirmAllBody'),
				okText: copy?.okText,
				hint: copy?.hint,
				run: exec,
			});
			return undefined;
		},
		[t, run, shell, rk]
	);
	// 危险操作：批量丢弃未跟踪文件（单次 busy 内顺序 clean，避免并发 IPC）
	const discardFiles = useCallback(
		(rels: readonly string[], copy?: ScmDangerConfirmCopy, skipConfirm?: boolean) => {
			const exec = () =>
				run(async () => {
					for (const rel of rels) {
						const r = (await shell!.invoke('git:clean', rel, false, rk)) as GitRunResult;
						if (!r?.ok) {
							return r;
						}
					}
					return { ok: true } as GitRunResult;
				});
			if (skipConfirm) {
				return exec();
			}
			setPendingDanger({
				title: copy?.title ?? t('scm.discardConfirmTitle'),
				body: copy?.body ?? t('scm.discardConfirmAllBody'),
				okText: copy?.okText,
				hint: copy?.hint,
				run: exec,
			});
			return undefined;
		},
		[t, run, shell, rk]
	);
	// 危险操作：未跟踪文件删除到回收站（主进程保证仅未跟踪文件可删）
	const discardUntracked = useCallback(
		(rels: readonly string[], copy?: ScmDangerConfirmCopy, skipConfirm?: boolean) => {
			const exec = () =>
				run(() => shell!.invoke('git:discardUntracked', { rels: [...rels] }, rk) as Promise<GitRunResult>);
			if (skipConfirm) {
				return exec();
			}
			setPendingDanger({
				title: copy?.title ?? t('scm.discardConfirmTitle'),
				body: copy?.body ?? t('scm.discardConfirmAllBody'),
				okText: copy?.okText,
				hint: copy?.hint,
				run: exec,
			});
			return undefined;
		},
		[t, run, shell, rk]
	);
	// info 未跟踪文件加入 .gitignore：向仓库根追加路径行（幂等），成功后刷新 status 隐藏条目
	const addToGitignore = useCallback(
		(rels: readonly string[]) =>
			run(() => shell!.invoke('git:addToGitignore', { rels: [...rels] }, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);
	const stageAll = useCallback(() => run(() => shell!.invoke('git:stageAll', rk) as Promise<GitRunResult>), [run, shell, rk]);
	// info 批量暂存/取消暂存（多选）：单次 run 内顺序执行，避免 N 次并发 IPC 与 busy 门失效
	const stageFiles = useCallback(
		(rels: readonly string[]) =>
			run(async () => {
				for (const rel of rels) {
					const r = (await shell!.invoke('git:stageFile', rel, rk)) as GitRunResult;
					if (!r?.ok) {
						return r;
					}
				}
				return { ok: true } as GitRunResult;
			}),
		[run, shell, rk]
	);
	const unstageFiles = useCallback(
		(rels: readonly string[]) =>
			run(async () => {
				for (const rel of rels) {
					const r = (await shell!.invoke('git:unstage', rel, rk)) as GitRunResult;
					if (!r?.ok) {
						return r;
					}
				}
				return { ok: true } as GitRunResult;
			}),
		[run, shell, rk]
	);
	const pull = useCallback(() => run(() => shell!.invoke('git:pull', rk) as Promise<GitRunResult>), [run, shell, rk]);
	const fetch = useCallback(() => run(() => shell!.invoke('git:fetch', rk) as Promise<GitRunResult>), [run, shell, rk]);
	// 危险操作：先挂起待确认（撤销提交回暂存区，不可自动撤销）
	// info 确认执行成功后经 onUndone 回传被撤销提交信息（空串表示后端未带回，前端跳过回填）
	const undoCommit = useCallback(
		(onUndone?: (commitMessage: string) => void) =>
			setPendingDanger({
				title: t('scm.undoCommitConfirmTitle'),
				body: t('scm.undoCommitConfirmBody'),
				run: async () => {
					let undone = '';
					const ok = await run(async () => {
						const r = (await shell!.invoke('git:undoCommit', rk)) as GitRunResult & { commitMessage?: string };
						if (r?.ok && typeof r.commitMessage === 'string') {
							undone = r.commitMessage;
						}
						return r;
					});
					if (ok && undone.trim()) {
						onUndone?.(undone);
					}
				},
			}),
		[t, run, shell, rk]
	);

	/**
	 * 提交：stageFirst 为真时先全量暂存再提交（smart commit 语义，由调用方按暂存区状态决定）。
	 * 暂存与提交必须合并在同一个执行体内——拆成两次 run 调用会被 busy 门拦下第二次；
	 * 任一步失败只报一次错。
	 */
	const commit = useCallback(
		(message: string, options: ScmCommitOptions | undefined, stageFirst: boolean) =>
			run(async () => {
				if (stageFirst) {
					const stage = (await shell!.invoke('git:stageAll', rk)) as GitRunResult;
					if (!stage?.ok) {
						return stage;
					}
				}
				return (await shell!.invoke('git:commit', message, options ?? {}, rk)) as GitRunResult;
			}),
		[run, shell, rk]
	);

	/** 提交能力探测（是否有可修补的 HEAD、是否配置用户身份） */
	const commitOptions = useCallback(
		() =>
			shell!.invoke('git:commitOptions', rk) as Promise<{
				ok?: boolean;
				canAmend?: boolean;
				hasUserName?: boolean;
				hasUserEmail?: boolean;
			}>,
		[shell, rk]
	);

	/** 删除分支（force 对应 -D） */
	const deleteBranch = useCallback(
		(name: string, force: boolean) => run(() => shell!.invoke('git:deleteBranch', name, force, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 请求删除分支（先挂起确认，确认后执行） */
	const requestDeleteBranch = useCallback(
		(name: string, force: boolean) =>
			setPendingDanger({
				title: t('scm.deleteBranch'),
				body: t('scm.deleteBranchConfirmBody', { name }),
				run: () => run(() => shell!.invoke('git:deleteBranch', name, force, rk) as Promise<GitRunResult>),
			}),
		[t, run, shell, rk]
	);

	/** 重命名分支 */
	const renameBranch = useCallback(
		(oldName: string, newName: string) => run(() => shell!.invoke('git:renameBranch', oldName, newName, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 切换分支 */
	const checkoutBranch = useCallback(
		(name: string) => run(() => shell!.invoke('git:checkoutBranch', name, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 切换远程分支（已有跟踪本地分支则切本地，否则建立本地跟踪分支） */
	const checkoutRemoteBranch = useCallback(
		(name: string) => run(() => shell!.invoke('git:checkoutRemoteBranch', name, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 新建并切换分支 */
	const createBranch = useCallback(
		(name: string) => run(() => shell!.invoke('git:createBranch', name, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 合并指定分支到当前分支 */
	const mergeBranch = useCallback(
		(name: string) => run(() => shell!.invoke('git:merge', { ref: name }, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 将当前分支变基到指定分支 */
	const rebaseBranch = useCallback(
		(name: string) => run(() => shell!.invoke('git:rebase', { ref: name }, rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);

	/** 推送：先查上游，无上游按当前分支建立上游后推送 */
	const push = useCallback(
		async (): Promise<boolean> => {
			if (!shell || busy) {
				return false;
			}
			setBusy(true);
			try {
				const remote = (await shell.invoke('git:remoteInfo', rk)) as {
					ok?: boolean;
					branch?: string;
					hasUpstream?: boolean;
				};
				const branch = remote?.branch ?? '';
				const r = (remote?.hasUpstream
					? ((await shell.invoke('git:push', rk)) as GitRunResult)
					: ((await shell.invoke('git:pushSetUpstream', { branch, rootKey: rk })) as GitRunResult));
				if (!r?.ok) {
					notifyScmError({ ...r, rootKey: rk });
					return false;
				}
				await refreshGit();
				return true;
			} finally {
				setBusy(false);
			}
		},
		[shell, busy, rk, refreshGit],
	);

	/** 同步更改（pull → push，同口径码管理视图 sync 语义；任一步失败即中断并提示） */
	const sync = useCallback(async (): Promise<boolean> => {
		if (!(await pull())) {
			return false;
		}
		return push();
	}, [pull, push]);

	/** stash 列表 */
	const stashList = useCallback(
		() => shell!.invoke('git:stashList', rk) as Promise<{ ok?: boolean; items?: Array<{ index: number; ref: string; date: string; message: string }>; error?: string }>,
		[shell, rk]
	);

	/** 储藏工作区更改（message 为空串时由 git 生成默认储藏信息） */
	const stash = useCallback(
		(message?: string) => run(() => shell!.invoke('git:stash', message ?? '', rk) as Promise<GitRunResult>),
		[run, shell, rk]
	);
	const stashPop = useCallback((index: number) => run(() => shell!.invoke('git:stashPop', index, rk) as Promise<GitRunResult>), [run, shell, rk]);
	const stashDrop = useCallback(
		(index: number, label?: string) =>
			setPendingDanger({
				title: t('scm.stashDropConfirmTitle'),
				body: t('scm.stashDropConfirmBody', { message: label ?? `@{${index}}` }),
				run: () => run(() => shell!.invoke('git:stashDrop', index, rk) as Promise<GitRunResult>),
			}),
		[t, run, shell, rk]
	);

	/** 危险操作确认：执行挂起的 run（沿用 busy/loading 包装），完成后清除挂起态 */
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

	/** cherry-pick / revert（冲突返回 conflict 错误码，由 UI 引导解决） */
	const cherryPick = useCallback((hash: string) => run(() => shell!.invoke('git:cherryPick', hash, rk) as Promise<GitRunResult>), [run, shell, rk]);
	const revertCommit = useCallback((hash: string) => run(() => shell!.invoke('git:revertCommit', hash, rk) as Promise<GitRunResult>), [run, shell, rk]);

	/** 合并编辑器数据源（共同祖先 + 当前/传入两侧内容） */
	const mergeInfo = useCallback(
		(relPath: string, theirs?: string) =>
			shell!.invoke('git:mergeInfo', { relPath, theirs, rootKey: rk }) as Promise<{
				ok?: boolean;
				baseRef?: string;
				oursRef?: string;
				theirsRef?: string;
				baseContent?: string;
				oursContent?: string;
				theirsContent?: string;
				hasTheirs?: boolean;
			}>,
		[shell, rk]
	);

	return useMemo(
		() => ({
			busy,
			pendingDanger,
			abort,
			continueOperation,
			abortOperation,
			stageFile,
			unstage,
			unstageAll,
			discardFile,
			discardFolder,
			discardAll,
			discardFiles,
			discardUntracked,
			addToGitignore,
			stageAll,
			stageFiles,
			unstageFiles,
			pull,
			fetch,
			push,
			sync,
			undoCommit,
			commit,
			commitOptions,
			deleteBranch,
			requestDeleteBranch,
			renameBranch,
			checkoutBranch,
			checkoutRemoteBranch,
			createBranch,
			mergeBranch,
			rebaseBranch,
			stashList,
			stash,
			stashPop,
			stashDrop,
			confirmDanger,
			cancelDanger,
			cherryPick,
			revertCommit,
			mergeInfo,
		}),
		[busy, pendingDanger, abort, continueOperation, abortOperation, stageFile, unstage, unstageAll, discardFile, discardFolder, discardAll, discardFiles, discardUntracked, addToGitignore, stageAll, stageFiles, unstageFiles, pull, fetch, push, sync, undoCommit, commit, commitOptions, deleteBranch, requestDeleteBranch, renameBranch, checkoutBranch, checkoutRemoteBranch, createBranch, mergeBranch, rebaseBranch, stashList, stash, stashPop, stashDrop, confirmDanger, cancelDanger, cherryPick, revertCommit, mergeInfo]
	);
}

export type ScmWriteActions = ReturnType<typeof useScmWriteActions>;
