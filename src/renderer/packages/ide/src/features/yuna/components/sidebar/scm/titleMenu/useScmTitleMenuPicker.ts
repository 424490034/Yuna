/**
 * SCM 标题动作选择器：候选加载、检出/合并/变基与删除类确认。
 */

import { useCallback, useRef, useState } from 'react';
import type { TFunction } from '../../../../i18n';
import { getScmTitlePickerTitle, loadScmTitlePickerOptions, type ScmTitleShell } from './titleMenuData';
import type { ScmActionResult, ScmTitlePickerKind, ScmTitlePickerState } from './titleMenuTypes';
import { decodeRemoteTagTarget, splitRemoteRef } from './titleMenuUtils';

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
}

/** 选择器 hook 返回值 */
export interface ScmTitleMenuPickerResult {
	/** 选择器状态 */
	picker: ScmTitlePickerState | null;
	/** 候选加载中 */
	pickerLoading: boolean;
	/** 打开选择器 */
	openPicker(kind: ScmTitlePickerKind): void;
	/** 关闭选择器 */
	cancelPicker(): void;
	/** 提交选择器值 */
	submitPicker(value: string): void;
}

/** 选择器 hook */
export function useScmTitleMenuPicker(params: UseScmTitleMenuPickerParams): ScmTitleMenuPickerResult {
	const { shell, t, rootKey, run, onError, requestConfirm, startRename } = params;
	// 选择器状态
	const [picker, setPicker] = useState<ScmTitlePickerState | null>(null);
	// 候选加载中
	const [pickerLoading, setPickerLoading] = useState(false);
	// 选择器请求序号（关闭后忽略过期加载结果）
	const pickerSeqRef = useRef(0);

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
					const options = await loadScmTitlePickerOptions({ shell, rootKey, kind });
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
		[shell, rootKey, t],
	);

	/** 关闭选择器并作废未完成的候选加载 */
	const cancelPicker = useCallback(() => {
		pickerSeqRef.current += 1;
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
				case 'pullFrom': {
					// 拆分完整引用为远端与分支短名后按远端拉取
					const parts = splitRemoteRef(value);
					if (!parts.remote || !parts.branch) {
						onError(t('scm.errAction'));
						return;
					}
					void run(
						() =>
							shell.invoke(
								'git:pullFrom',
								{ remote: parts.remote, branch: parts.branch },
								rootKey,
							) as Promise<ScmActionResult>,
					);
					return;
				}
				case 'pushTo':
					// 省略 branch，git 推送当前 HEAD 分支
					void run(() => shell.invoke('git:pushTo', { remote: value }, rootKey) as Promise<ScmActionResult>);
					return;
			default:
				return;
			}
		},
		[picker, shell, rootKey, run, requestConfirm, startRename, onError, t],
	);

	return { picker, pickerLoading, openPicker, cancelPicker, submitPicker };
}
