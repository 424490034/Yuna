/**
 * SCM 标题动作表单弹窗：重命名、新增远程、创建标签、创建工作树与危险确认。
 */

import { useCallback, useState } from 'react';
import type { TFunction } from '../../../../i18n';
import type { ScmTitleShell } from './titleMenuData';
import type {
	ScmActionResult,
	ScmTitleConfirmState,
	ScmTitleRemoteInput,
	ScmTitleWorktreeInput,
} from './titleMenuTypes';

/** 表单弹窗 hook 入参 */
export interface UseScmTitleMenuDialogsParams {
	/** shell 调用入口 */
	shell: ScmTitleShell | undefined;
	/** 翻译函数 */
	t: TFunction;
	/** 目标仓库根 */
	rootKey: string;
	/** 统一执行 */
	run(task: () => Promise<ScmActionResult>): Promise<boolean>;
}

/** 表单弹窗 hook 返回值 */
export interface ScmTitleMenuDialogsResult {
	/** 重命名分支目标 */
	renameTarget: string | null;
	/** 从起点创建分支的起点提交哈希（null 表示弹窗关闭） */
	branchFromPoint: string | null;
	/** 新增远程弹窗 */
	addRemoteOpen: boolean;
	/** 创建标签弹窗 */
	createTagOpen: boolean;
	/** 创建工作树弹窗 */
	createWorktreeOpen: boolean;
	/** 确认弹窗 */
	confirm: ScmTitleConfirmState | null;
	/** 挂起危险确认 */
	requestConfirm(title: string, body: string, task: () => Promise<boolean>): void;
	/** 打开新增远程弹窗 */
	openAddRemote(): void;
	/** 打开创建标签弹窗 */
	openCreateTag(): void;
	/** 打开创建工作树弹窗 */
	openCreateWorktree(): void;
	/** 进入分支重命名 */
	startRename(name: string): void;
	/** 进入从起点创建分支命名 */
	startBranchName(startPoint: string): void;
	/** 关闭重命名弹窗 */
	cancelRename(): void;
	/** 提交重命名 */
	submitRename(name: string): void;
	/** 关闭从起点创建分支弹窗 */
	cancelBranchName(): void;
	/** 提交从起点创建分支 */
	submitBranchName(name: string): void;
	/** 关闭新增远程弹窗 */
	closeAddRemote(): void;
	/** 提交新增远程 */
	submitAddRemote(input: ScmTitleRemoteInput): void;
	/** 关闭创建标签弹窗 */
	closeCreateTag(): void;
	/** 提交创建标签 */
	submitCreateTag(input: { name: string; message: string }): void;
	/** 关闭创建工作树弹窗 */
	closeCreateWorktree(): void;
	/** 提交创建工作树 */
	submitCreateWorktree(input: ScmTitleWorktreeInput): void;
	/** 确认执行 */
	acceptConfirm(): void;
	/** 取消确认 */
	cancelConfirm(): void;
}

/** 表单弹窗 hook */
export function useScmTitleMenuDialogs(params: UseScmTitleMenuDialogsParams): ScmTitleMenuDialogsResult {
	const { shell, rootKey, run } = params;
	// 重命名分支目标
	const [renameTarget, setRenameTarget] = useState<string | null>(null);
	// 从起点创建分支的起点提交哈希
	const [branchFromPoint, setBranchFromPoint] = useState<string | null>(null);
	// 新增远程弹窗
	const [addRemoteOpen, setAddRemoteOpen] = useState(false);
	// 创建标签弹窗
	const [createTagOpen, setCreateTagOpen] = useState(false);
	// 创建工作树弹窗
	const [createWorktreeOpen, setCreateWorktreeOpen] = useState(false);
	// 确认弹窗
	const [confirm, setConfirm] = useState<ScmTitleConfirmState | null>(null);

	/** 挂起危险确认 */
	const requestConfirm = useCallback((title: string, body: string, task: () => Promise<boolean>) => {
		setConfirm({ title, body, run: task });
	}, []);

	/** 提交重命名分支 */
	const submitRename = useCallback(
		async (name: string) => {
			const oldName = renameTarget;
			if (!shell || !oldName || !name.trim()) {
				return;
			}
			const ok = await run(
				() => shell.invoke('git:renameBranch', oldName, name.trim(), rootKey) as Promise<ScmActionResult>,
			);
			if (ok) {
				setRenameTarget(null);
			}
		},
		[shell, renameTarget, run, rootKey],
	);

	/** 提交从起点创建分支：携带暂存的起点哈希建分支 */
	const submitBranchName = useCallback(
		async (name: string) => {
			const startPoint = branchFromPoint;
			if (!shell || !startPoint || !name.trim()) {
				return;
			}
			const ok = await run(
				() => shell.invoke('git:createBranch', name.trim(), rootKey, startPoint) as Promise<ScmActionResult>,
			);
			if (ok) {
				setBranchFromPoint(null);
			}
		},
		[shell, branchFromPoint, run, rootKey],
	);

	/** 提交新增远程 */
	const submitAddRemote = useCallback(
		async (input: ScmTitleRemoteInput) => {
			if (!shell || !input.name.trim() || !input.url.trim()) {
				return;
			}
			const ok = await run(
				() =>
					shell.invoke(
						'git:addRemote',
						{ name: input.name.trim(), url: input.url.trim() },
						rootKey,
					) as Promise<ScmActionResult>,
			);
			if (ok) {
				setAddRemoteOpen(false);
			}
		},
		[shell, run, rootKey],
	);

	/** 提交创建标签 */
	const submitCreateTag = useCallback(
		async (input: { name: string; message: string }) => {
			if (!shell || !input.name.trim()) {
				return;
			}
			const ok = await run(
				() =>
					shell.invoke(
						'git:createTag',
						{ name: input.name.trim(), message: input.message.trim() },
						rootKey,
					) as Promise<ScmActionResult>,
			);
			if (ok) {
				setCreateTagOpen(false);
			}
		},
		[shell, run, rootKey],
	);

	/** 提交创建工作树 */
	const submitCreateWorktree = useCallback(
		async (input: ScmTitleWorktreeInput) => {
			if (!shell || !input.path.trim()) {
				return;
			}
			const ok = await run(
				() =>
					shell.invoke(
						'git:worktreeAdd',
						{
							path: input.path.trim(),
							branch: input.branch.trim(),
							createBranch: input.createBranch,
						},
						rootKey,
					) as Promise<ScmActionResult>,
			);
			if (ok) {
				setCreateWorktreeOpen(false);
			}
		},
		[shell, run, rootKey],
	);

	/** 确认执行：成功后关闭 */
	const acceptConfirm = useCallback(() => {
		const current = confirm;
		if (!current) {
			return;
		}
		void current.run().then((ok) => {
			if (ok) {
				setConfirm(null);
			}
		});
	}, [confirm]);

	/** 关闭重命名弹窗 */
	const cancelRename = useCallback(() => setRenameTarget(null), []);
	/** 关闭从起点创建分支弹窗 */
	const cancelBranchName = useCallback(() => setBranchFromPoint(null), []);
	/** 关闭新增远程弹窗 */
	const closeAddRemote = useCallback(() => setAddRemoteOpen(false), []);
	/** 打开创建标签弹窗 */
	const openCreateTag = useCallback(() => setCreateTagOpen(true), []);
	/** 关闭创建标签弹窗 */
	const closeCreateTag = useCallback(() => setCreateTagOpen(false), []);
	/** 关闭创建工作树弹窗 */
	const closeCreateWorktree = useCallback(() => setCreateWorktreeOpen(false), []);
	/** 打开新增远程弹窗 */
	const openAddRemote = useCallback(() => setAddRemoteOpen(true), []);
	/** 打开创建工作树弹窗 */
	const openCreateWorktree = useCallback(() => setCreateWorktreeOpen(true), []);
	/** 设置重命名目标 */
	const startRename = useCallback((name: string) => setRenameTarget(name), []);
	/** 设置从起点创建分支的起点哈希 */
	const startBranchName = useCallback((startPoint: string) => setBranchFromPoint(startPoint), []);
	/** 关闭确认弹窗 */
	const cancelConfirm = useCallback(() => setConfirm(null), []);

	// 动作集合（供主 hook 组合）
	const actions = {
		openAddRemote,
		openCreateTag,
		openCreateWorktree,
		startRename,
		startBranchName,
	};

	return {
		renameTarget,
		branchFromPoint,
		addRemoteOpen,
		createTagOpen,
		createWorktreeOpen,
		confirm,
		requestConfirm,
		cancelRename,
		submitRename,
		cancelBranchName,
		submitBranchName,
		closeAddRemote,
		submitAddRemote,
		closeCreateTag,
		submitCreateTag,
		closeCreateWorktree,
		submitCreateWorktree,
		acceptConfirm,
		cancelConfirm,
		...actions,
	};
}
