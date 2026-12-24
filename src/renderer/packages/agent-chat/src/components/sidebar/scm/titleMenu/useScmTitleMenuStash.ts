/**
 * SCM 标题动作储藏弹窗：三种储藏变体的可选消息提交。
 */

import { useCallback, useState } from 'react';
import { SCM_STASH_VARIANT_CHANNELS, type ScmStashVariant } from '../ScmStashMessageModal';
import type { ScmTitleShell } from './titleMenuData';
import type { ScmActionResult } from './titleMenuTypes';

/** 储藏弹窗 hook 入参 */
export interface UseScmTitleMenuStashParams {
	/** shell 调用入口 */
	shell: ScmTitleShell | undefined;
	/** 目标仓库根 */
	rootKey: string;
	/** 统一执行 */
	run(task: () => Promise<ScmActionResult>): Promise<boolean>;
}

/** 储藏弹窗 hook 返回值 */
export interface ScmTitleMenuStashResult {
	/** 当前储藏变体（null 表示弹窗关闭） */
	stashVariant: ScmStashVariant | null;
	/** 打开指定变体的储藏弹窗 */
	openStash(variant: ScmStashVariant): void;
	/** 关闭储藏弹窗（不执行储藏） */
	closeStash(): void;
	/** 提交储藏（消息可为空串） */
	submitStash(message: string): void;
}

/** 按变体构造通道入参：普通储藏为位置参数，其余为选项对象 */
function buildStashArgs(variant: ScmStashVariant, message: string, rootKey: string): unknown[] {
	return variant === 'changes' ? [message, rootKey] : [{ message }, rootKey];
}

/** SCM 标题动作储藏弹窗 hook */
export function useScmTitleMenuStash(params: UseScmTitleMenuStashParams): ScmTitleMenuStashResult {
	const { shell, rootKey, run } = params;
	// 当前储藏变体
	const [stashVariant, setStashVariant] = useState<ScmStashVariant | null>(null);

	/** 打开指定变体的储藏弹窗 */
	const openStash = useCallback((variant: ScmStashVariant) => setStashVariant(variant), []);

	/** 关闭储藏弹窗 */
	const closeStash = useCallback(() => setStashVariant(null), []);

	/** 提交储藏：成功关闭弹窗 */
	const submitStash = useCallback(
		(message: string) => {
			const variant = stashVariant;
			if (!shell || !variant) {
				return;
			}
			const channel = SCM_STASH_VARIANT_CHANNELS[variant];
			const args = buildStashArgs(variant, message, rootKey);
			void run(() => shell.invoke(channel, ...args) as Promise<ScmActionResult>).then((ok) => {
				if (ok) {
					setStashVariant(null);
				}
			});
		},
		[shell, rootKey, run, stashVariant],
	);

	return { stashVariant, openStash, closeStash, submitStash };
}
