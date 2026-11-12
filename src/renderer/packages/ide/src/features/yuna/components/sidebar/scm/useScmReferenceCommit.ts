/**
 * 参考根提交状态：暂存策略、消息生成与动作收口。
 */

import { useCallback, useMemo } from 'react';
import type { TFunction } from '../../../i18n';
import type { ScmCommitOptions } from '../../../hooks/useScmWriteActions';
import { useScmCommitAction, type ScmCommitAction } from '../../../hooks/useScmCommitAction';
import type { ScmCommitPrimaryAction } from './types';
import type { ReferenceScmActions } from './scmGroupTypes';
import { buildRefCommitMessage, scmCommitActionLabel } from './scmGroupUtils';
import { useScmCommitComposer } from './useScmCommitComposer';

type Shell = NonNullable<Window['yunaShell']>;

/** 参考根提交入参 */
export interface ScmReferenceCommitParams {
	/** 国际化函数 */
	t: TFunction;
	/** shell 通道 */
	shell: Shell | undefined;
	/** 根键 */
	rootKey: string;
	/** 写操作集合 */
	actions: ReferenceScmActions;
	/** 该根变更路径 */
	paths: readonly string[];
	/** 已暂存路径数 */
	stagedCount: number;
	/** 是否有写操作进行中 */
	busy: boolean;
}

/** 参考根提交结果 */
export interface ScmReferenceCommitState extends ReturnType<typeof useScmCommitComposer> {
	/** 记忆的提交动作 */
	commitAction: ScmCommitAction;
	/** 提交按钮禁用条件 */
	commitDisabled: boolean;
	/** 当前动作文案 */
	commitActionLabel: string;
	/** 选择主提交动作 */
	handleSelectAction(next: ScmCommitPrimaryAction): void;
}

/** 参考根提交 hook */
export function useScmReferenceCommit(params: ScmReferenceCommitParams): ScmReferenceCommitState {
	const { t, shell, rootKey, actions, paths, stagedCount, busy } = params;
	// 提交动作偏好
	const { action: commitAction, setAction: setCommitAction } = useScmCommitAction();
	// 空消息自动生成
	const buildMessage = useCallback(() => buildRefCommitMessage(paths), [paths]);
	// 提交执行：修补只提交暂存区，普通提交暂存区为空时先全量暂存
	const commit = useCallback(
		async (message: string, options: ScmCommitOptions | undefined) => {
			const amend = options?.amend === true;
			const includeUnstaged = !amend && stagedCount === 0;
			return actions.commit(rootKey, message, includeUnstaged, options);
		},
		[actions, rootKey, stagedCount]
	);
	// 提交后的推送/同步
	const runAfter = useCallback(
		async (action: ScmCommitAction) => {
			if (action === 'commitPush') {
				await actions.push(rootKey);
			} else if (action === 'commitSync') {
				await actions.sync(rootKey);
			}
		},
		[actions, rootKey]
	);
	// 提交 composer
	const composer = useScmCommitComposer({
		shell,
		rootKey,
		changeCount: paths.length,
		buildMessage,
		commit,
		runAfter,
	});
	/** 提交按钮禁用条件 */
	const commitDisabled = busy || paths.length === 0 || composer.diagnostics.blocked;

	/** 主提交动作选择：修补为一次性动作，其余记忆并立即执行 */
	const handleSelectAction = useCallback(
		(next: ScmCommitPrimaryAction) => {
			if (next === 'commitAmend') {
				void composer.submit({ amend: true });
				return;
			}
			setCommitAction(next);
			void composer.runAction(next);
		},
		[setCommitAction, composer]
	);

	return useMemo(
		() => ({
			...composer,
			commitAction,
			commitDisabled,
			commitActionLabel: scmCommitActionLabel(t, commitAction),
			handleSelectAction,
		}),
		[composer, commitAction, commitDisabled, t, handleSelectAction]
	);
}
