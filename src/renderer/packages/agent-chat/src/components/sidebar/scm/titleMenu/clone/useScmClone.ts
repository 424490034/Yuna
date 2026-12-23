/**
 * SCM 标题动作克隆 hook：仓库地址与目标目录收集、目录选择与克隆执行。
 */

import { useCallback, useState } from 'react';
import type { TFunction } from '../../../../../i18n';
import type { ScmTitleCloneInput } from '../titleMenuTypes';
import type { ScmTitleShell } from '../titleMenuData';
import type { ScmActionResult } from '../titleMenuTypes';

/** 目录选择结果（宽松形状） */
interface PickDirectoryResult {
	/** 是否成功 */
	ok?: boolean;
	/** 用户是否取消 */
	canceled?: boolean;
	/** 所选目录 */
	path?: string;
}

/** 克隆 hook 入参 */
export interface UseScmCloneParams {
	/** shell 调用入口 */
	shell: ScmTitleShell | undefined;
	/** 目标仓库根 */
	rootKey: string;
	/** 翻译函数 */
	t: TFunction;
	/** 统一执行（成功刷新、失败提示） */
	run(task: () => Promise<ScmActionResult>): Promise<boolean>;
	/** 错误提示 */
	onError(message: string): void;
}

/** 克隆 hook 返回值 */
export interface ScmCloneResult {
	/** 克隆弹窗是否打开 */
	cloneOpen: boolean;
	/** 打开克隆弹窗 */
	openClone(): void;
	/** 关闭克隆弹窗（不执行克隆） */
	closeClone(): void;
	/** 通过目录选择器挑选目标目录 */
	pickDirectory(): Promise<string>;
	/** 提交克隆 */
	submitClone(input: ScmTitleCloneInput): void;
}

/** SCM 标题动作克隆 hook */
export function useScmClone(params: UseScmCloneParams): ScmCloneResult {
	const { shell, rootKey, t, run, onError } = params;
	// 克隆弹窗是否打开
	const [cloneOpen, setCloneOpen] = useState(false);

	/** 打开克隆弹窗 */
	const openClone = useCallback(() => setCloneOpen(true), []);

	/** 关闭克隆弹窗 */
	const closeClone = useCallback(() => setCloneOpen(false), []);

	/** 通过 workspace:pickDirectory 挑选目标目录（取消返回空串） */
	const pickDirectory = useCallback(async (): Promise<string> => {
		if (!shell) {
			return '';
		}
		const picked = (await shell.invoke('workspace:pickDirectory')) as PickDirectoryResult | null;
		if (!picked || picked.canceled === true || !picked.ok || !picked.path) {
			onError(t('scm.clone.cancelled'));
			return '';
		}
		return picked.path;
	}, [shell, t, onError]);

	/** 提交克隆：携带 rootKey 调用 git:clone，成功后关闭弹窗 */
	const submitClone = useCallback(
		(input: ScmTitleCloneInput) => {
			if (!shell) {
				return;
			}
			void run(() => shell.invoke('git:clone', { url: input.url, path: input.path }, rootKey) as Promise<ScmActionResult>).then(
				(ok) => {
					if (ok) {
						setCloneOpen(false);
					}
				},
			);
		},
		[shell, rootKey, run],
	);

	return { cloneOpen, openClone, closeClone, pickDirectory, submitClone };
}
