/**
 * SCM 标题动作选择器：候选加载、检出/合并/变基与删除类确认。
 */

import { useCallback, useRef, useState } from 'react';
import type { TFunction } from '../../../../i18n';
import { getScmTitlePickerTitle, loadScmTitlePickerOptions, type ScmTitleShell } from './titleMenuData';
import type {
	ScmActionResult,
	ScmTitlePickerKind,
	ScmTitlePickerState,
	ScmTitleReferenceRootOption,
} from './titleMenuTypes';
import { decodeRemoteTagTarget, splitRemoteRef } from './titleMenuUtils';

/** 关闭存储库广播事件名（AppMainWorkspace 消费后逐个关闭参考根） */
export const SCM_CLOSE_REPOSITORY_EVENT = 'yuna:scm-close-repository';

/** 关闭存储库广播 detail 结构 */
export interface ScmCloseRepositoryDetail {
	/** 待关闭的参考根键列表 */
	rootKeys: string[];
}

/** 选择器 hook 入参 */
export interface UseScmTitleMenuPickerParams {
	/** shell 调用入口 */
	shell: ScmTitleShell | undefined;
	/** 翻译函数 */
	t: TFunction;
	/** 目标仓库根 */
	rootKey: string;
	/** 统一执行 */
	run(task: () => Promise<ScmActionResult>): Promise<boolean>;
	/** 错误提示 */
	onError(message: string): void;
	/** 挂起危险确认 */
	requestConfirm(title: string, body: string, task: () => Promise<boolean>): void;
	/** 进入分支重命名 */
	startRename(name: string): void;
	/** 进入从起点创建分支命名（携带起点提交哈希） */
	startBranchName(startPoint: string): void;
	/** 参考根清单（关闭存储库类选择器数据源） */
	referenceRoots?: ScmTitleReferenceRootOption[];
}

/** 选择器 hook 返回值 */
export interface ScmTitleMenuPickerResult {
	/** 选择器状态 */
	picker: ScmTitlePickerState | null;
	/** 候选加载中 */
	pickerLoading: boolean;
	/** 打开选择器 */
	openPicker(kind: ScmTitlePickerKind): void;
	/** 打开拉取（变基）选择器（withSync 为真时成功后接续推送） */
	openRebasePicker(withSync: boolean): void;
	/** 打开强制推送选择器（两步：远端 → 分支） */
	openForcePicker(): void;
	/** 关闭选择器 */
	cancelPicker(): void;
	/** 提交选择器值 */
	submitPicker(value: string): void;
}

/** 选择器 hook */
export function useScmTitleMenuPicker(params: UseScmTitleMenuPickerParams): ScmTitleMenuPickerResult {
	const { shell, t, rootKey, run, onError, requestConfirm, startRename, startBranchName, referenceRoots } = params;
	// 选择器状态
	const [picker, setPicker] = useState<ScmTitlePickerState | null>(null);
	// 候选加载中
	const [pickerLoading, setPickerLoading] = useState(false);
	// 选择器请求序号（关闭后忽略过期加载结果）
	const pickerSeqRef = useRef(0);
	// 推送第二步挂起的远端名（第一步选定后暂存）
	const pendingPushRemoteRef = useRef('');
	// 从…创建分支挂起的起点提交哈希（第一步选定后暂存）
	const pendingBranchFromRef = useRef('');
	// 同步（变基）挂起标志：拉取（变基）成功后接续推送
	const syncAfterPullRef = useRef(false);
	// 强制推送挂起的远端名（pushToForce 第一步选定后暂存）
	const pendingForceRemoteRef = useRef('');

	/** 广播关闭参考根请求（AppMainWorkspace 消费后逐个调用 removeReferenceFolder） */
	const dispatchCloseRepositories = useCallback((rootKeys: string[]) => {
		if (typeof window === 'undefined' || rootKeys.length === 0) {
			return;
		}
		window.dispatchEvent(new CustomEvent<ScmCloseRepositoryDetail>(SCM_CLOSE_REPOSITORY_EVENT, { detail: { rootKeys } }));
	}, []);

	/** 打开选择器并按种类加载候选 */
	const openPicker = useCallback(
		(kind: ScmTitlePickerKind) => {
			if (!shell) {
				return;
			}
			const title = getScmTitlePickerTitle(kind, t);
			const seq = pickerSeqRef.current + 1;
			pickerSeqRef.current = seq;
			setPicker({ kind, title, options: [] });
			setPickerLoading(true);
			void (async () => {
				try {
					const options = await loadScmTitlePickerOptions({ shell, rootKey, kind, referenceRoots });
					if (pickerSeqRef.current === seq) {
						setPicker({ kind, title, options });
					}
				} catch {
					if (pickerSeqRef.current === seq) {
						setPicker({ kind, title, options: [] });
					}
				} finally {
					if (pickerSeqRef.current === seq) {
						setPickerLoading(false);
					}
				}
			})();
		},
		[shell, rootKey, t, referenceRoots],
	);

	/** 关闭选择器并作废未完成的候选加载（同时清空挂起远端、建分支起点与变基接续标志） */
	const cancelPicker = useCallback(() => {
		pickerSeqRef.current += 1;
		pendingPushRemoteRef.current = '';
		pendingForceRemoteRef.current = '';
		pendingBranchFromRef.current = '';
		syncAfterPullRef.current = false;
		setPicker(null);
		setPickerLoading(false);
	}, []);

	/** 提交选择器值：普通动作直接执行，删除类动作先确认 */
	const submitPicker = useCallback(
		(value: string) => {
			const kind = picker?.kind;
			if (!kind) {
				return;
			}
			pickerSeqRef.current += 1;
			setPicker(null);
			if (!shell || !value) {
				return;
			}
			switch (kind) {
				case 'merge':
				case 'rebase':
					void run(
						() =>
							shell.invoke(
								kind === 'merge' ? 'git:merge' : 'git:rebase',
								{ ref: value },
								rootKey,
							) as Promise<ScmActionResult>,
					);
					return;
			case 'checkout':
				void run(() => shell.invoke('git:checkoutBranch', value, rootKey) as Promise<ScmActionResult>);
				return;
			// 检出（分离 HEAD）：选定引用直接按其提交哈希分离检出，不弹确认
			case 'checkoutDetached':
				void run(() => shell.invoke('git:checkoutCommit', value, rootKey) as Promise<ScmActionResult>);
				return;
			// 从…创建分支第一步：暂存起点提交哈希并进入分支命名
			case 'branchFrom':
				pendingBranchFromRef.current = value;
				startBranchName(value);
				return;
				case 'rename':
					startRename(value);
					return;
				case 'deleteBranch':
					requestConfirm(t('scm.deleteBranch'), t('scm.deleteBranchConfirmBody', { name: value }), () =>
						run(() => shell.invoke('git:deleteBranch', value, false, rootKey) as Promise<ScmActionResult>),
					);
					return;
				case 'deleteRemoteBranch': {
					const parts = splitRemoteRef(value);
					if (!parts.remote || !parts.branch) {
						onError(t('scm.errAction'));
						return;
					}
					requestConfirm(
						t('scm.action.deleteRemoteBranch'),
						t('scm.deleteRemoteBranchConfirmBody', { name: value }),
						() =>
							run(
								() =>
									shell.invoke(
										'git:deleteRemoteBranch',
										{ remote: parts.remote, branch: parts.branch },
										rootKey,
									) as Promise<ScmActionResult>,
							),
					);
					return;
				}
				case 'deleteTag':
					requestConfirm(t('scm.deleteTag'), t('scm.deleteTagConfirmBody', { name: value }), () =>
						run(() => shell.invoke('git:deleteTag', { name: value }, rootKey) as Promise<ScmActionResult>),
					);
					return;
				case 'deleteRemoteTag': {
					const target = decodeRemoteTagTarget(value);
					if (!target.remote || !target.name) {
						onError(t('scm.errAction'));
						return;
					}
					requestConfirm(
						t('scm.deleteRemoteTag'),
						t('scm.deleteRemoteTagConfirmBody', { name: target.name }),
						() =>
							run(
								() =>
									shell.invoke(
										'git:deleteRemoteTag',
										{ remote: target.remote, name: target.name },
										rootKey,
									) as Promise<ScmActionResult>,
							),
					);
					return;
				}
				case 'openWorktree':
					void (async () => {
						try {
							const result = (await shell.invoke('shell:openDefault', value)) as ScmActionResult;
							if (result?.ok !== true) {
								await shell.invoke('shell:revealAbsolutePath', value);
							}
						} catch {
							onError(t('scm.errAction'));
						}
					})();
					return;
				case 'deleteWorktree':
					requestConfirm(t('scm.deleteWorktree'), t('scm.deleteWorktreeConfirmBody', { path: value }), () =>
						run(() => shell.invoke('git:worktreeRemove', { path: value }, rootKey) as Promise<ScmActionResult>),
					);
					return;
				case 'removeRemote':
					requestConfirm(t('scm.removeRemote'), t('scm.removeRemoteConfirmBody', { name: value }), () =>
						run(() => shell.invoke('git:removeRemote', { name: value }, rootKey) as Promise<ScmActionResult>),
					);
					return;
			case 'pullFrom':
			case 'pullFromRebase': {
				// 拆分完整引用为远端与分支短名
				const parts = splitRemoteRef(value);
				if (!parts.remote || !parts.branch) {
					onError(t('scm.errAction'));
					return;
				}
				const isRebase = kind === 'pullFromRebase';
				// 变基会改写未推送提交，先确认再执行；成功后按同步（变基）标志接续推送
				const pullTask = () =>
					run(
						() =>
							shell.invoke(
								'git:pullFrom',
								// 仅变基路径携带 rebase 标志，普通拉取保持原入参形态
								isRebase
									? { remote: parts.remote, branch: parts.branch, rebase: true }
									: { remote: parts.remote, branch: parts.branch },
								rootKey,
							) as Promise<ScmActionResult>,
					);
				if (!isRebase) {
					void pullTask();
					return;
				}
				const pullRemote = parts.remote;
				const pullBranch = parts.branch;
				const doSyncPush = syncAfterPullRef.current;
				requestConfirm(
					t('scm.action.pullRebase'),
					t('scm.pullRebaseConfirmBody', { remote: pullRemote, branch: pullBranch }),
					async () => {
						const ok = await pullTask();
						if (!ok || !doSyncPush) {
							syncAfterPullRef.current = false;
							return ok;
						}
						syncAfterPullRef.current = false;
						// 同步（变基）：变基拉取成功后推送当前分支
						return run(() => shell.invoke('git:push', rootKey) as Promise<ScmActionResult>);
					},
				);
				return;
			}
				case 'pushTo':
					// 第一步：记录远端并进入分支选择，不直接推送
					pendingPushRemoteRef.current = value;
					openPicker('pushToBranch');
					return;
				// 强制推送第一步：记录远端并进入分支选择
				case 'pushToForce':
					pendingForceRemoteRef.current = value;
					openPicker('pushToBranchForce');
					return;
				// 推送第二步：按挂起远端与所选分支推送
				case 'pushToBranch': {
					// 挂起远端缺失（异常路径）时提示错误
					const remote = pendingPushRemoteRef.current;
					if (!remote) {
						onError(t('scm.errAction'));
						return;
					}
					pendingPushRemoteRef.current = '';
					void run(
						() =>
							shell.invoke(
								'git:pushTo',
								{ remote, branch: value },
								rootKey,
							) as Promise<ScmActionResult>,
					);
					return;
				}
				// 强制推送第二步：确认后按挂起远端与所选分支执行 --force-with-lease 推送
				case 'pushToBranchForce': {
					const remote = pendingForceRemoteRef.current;
					if (!remote) {
						onError(t('scm.errAction'));
						return;
					}
					pendingForceRemoteRef.current = '';
					requestConfirm(
						t('scm.action.forcePush'),
						t('scm.forcePushConfirmBody', { remote, branch: value }),
						() =>
							run(
								() =>
									shell.invoke(
										'git:pushTo',
										{ remote, branch: value, forceWithLease: true },
										rootKey,
									) as Promise<ScmActionResult>,
							),
					);
					return;
				}
				// 关闭存储库：确认后广播关闭所选参考根
				case 'closeRepository': {
					const target = referenceRoots?.find((root) => root.rootKey === value);
					// 根键不在参考根清单（异常路径或已关闭）时静默忽略
					if (!target) {
						return;
					}
					requestConfirm(
						t('scm.action.closeRepository'),
						t('scm.closeRepositoryConfirmBody', { name: target.name }),
						() => {
							dispatchCloseRepositories([value]);
							return Promise.resolve(true);
						},
					);
					return;
				}
				// 关闭其他存储库：选定保留根，确认后广播关闭其余全部
				case 'closeOtherRepositories': {
					const roots = referenceRoots ?? [];
					// 仅一个参考根（或清单异常为空）时没有"其余"可关，静默忽略
					const others = roots.filter((root) => root.rootKey !== value);
					if (roots.length === 0 || others.length === 0) {
						return;
					}
					// 保留根展示名（异常路径下回退根键）
					const keepName = roots.find((root) => root.rootKey === value)?.name ?? value;
					requestConfirm(
						t('scm.action.closeOtherRepositories'),
						t('scm.closeOtherConfirmBody', { name: keepName, count: others.length }),
						() => {
							dispatchCloseRepositories(others.map((root) => root.rootKey));
							return Promise.resolve(true);
						},
					);
					return;
				}
				default:
				return;
			}
		},
		[picker, shell, rootKey, run, requestConfirm, startRename, startBranchName, onError, t, openPicker, dispatchCloseRepositories, referenceRoots],
	);

	/** 打开拉取（变基）选择器，并可标记成功后接续推送（同步（变基）） */
	const openRebasePicker = useCallback(
		(withSync: boolean) => {
			syncAfterPullRef.current = withSync;
			openPicker('pullFromRebase');
		},
		[openPicker],
	);

	/** 打开强制推送两步选择器 */
	const openForcePicker = useCallback(() => {
		openPicker('pushToForce');
	}, [openPicker]);

	return {
		picker,
		pickerLoading,
		openPicker,
		openRebasePicker,
		openForcePicker,
		cancelPicker,
		submitPicker,
	};
}
