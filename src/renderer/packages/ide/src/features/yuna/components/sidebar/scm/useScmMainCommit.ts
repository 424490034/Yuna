/**
 * 主项目提交状态：提交范围、消息生成、能力探测与动作收口。
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { TFunction } from '../../../i18n';
import type { ScmCommitOptions, ScmWriteActions } from '../../../hooks/useScmWriteActions';
import { useScmCommitAction, type ScmCommitAction } from '../../../hooks/useScmCommitAction';
import { resolveCommitScope } from '../../../utils/scmCommitScope';
import type { ScmCommitPrimaryAction, ScmOperationState } from './types';
import { buildAutoMessage, scmCommitActionLabel } from './scmGroupUtils';
import { useScmCommitComposer } from './useScmCommitComposer';

type Shell = NonNullable<Window['yunaShell']>;

/** 主项目提交入参 */
export interface ScmMainCommitParams {
	/** 国际化函数 */
	t: TFunction;
	/** shell 通道 */
	shell: Shell | undefined;
	/** 写操作集合 */
	actions: ScmWriteActions;
	/** 已暂存路径 */
	staged: readonly string[];
	/** 未暂存路径 */
	unstaged: readonly string[];
	/** 未跟踪路径 */
	untracked: readonly string[];
	/** 冲突路径 */
	conflicts: readonly string[];
	/** 仓库进行中的操作状态 */
	operation?: ScmOperationState;
	/** 变基进行中的提交信息 */
	rebaseCommitMessage?: string;
}

/** 主项目提交结果 */
export interface ScmMainCommitState extends ReturnType<typeof useScmCommitComposer> {
	/** 记忆的提交动作 */
	commitAction: ScmCommitAction;
	/** 提交按钮禁用条件 */
	commitDisabled: boolean;
	/** 当前动作文案 */
	commitActionLabel: string;
	/** 选择主提交动作 */
	handleSelectAction(next: ScmCommitPrimaryAction): void;
}

/** 主项目提交 hook */
export function useScmMainCommit(params: ScmMainCommitParams): ScmMainCommitState {
	const { t, shell, actions, staged, unstaged, untracked, conflicts, operation, rebaseCommitMessage } = params;
	// 变基进行中标记
	const rebaseActive = operation === 'rebase-merge' || operation === 'rebase-apply';
	// 变基消息一次性回填标记
	const rebasePrefilledRef = useRef(false);
	// 提交动作偏好
	const { action: commitAction, setAction: setCommitAction } = useScmCommitAction();
	// 提交范围：暂存区为空且无冲突时走 smart commit
	const commitScope = useMemo(
		() => resolveCommitScope({ staged, unstaged, untracked, conflicts, amend: false }),
		[staged, unstaged, untracked, conflicts]
	);
	// 空消息自动生成来源（已暂存优先，否则全部变更）
	const buildMessage = useCallback(
		() => buildAutoMessage(staged.length > 0 ? staged : [...staged, ...unstaged, ...untracked]),
		[staged, unstaged, untracked]
	);
	// 提交执行：修补只提交暂存区，普通提交按范围自动暂存
	const commit = useCallback(
		async (message: string, options: ScmCommitOptions | undefined) => {
			const amend = options?.amend === true;
			const scope = amend ? resolveCommitScope({ staged, unstaged, untracked, conflicts, amend: true }) : commitScope;
			if (!amend && scope.commitCount === 0) {
				return false;
			}
			const stageFirst = options?.all === true ? false : scope.autoStageAll;
			return actions.commit(message, options, stageFirst);
		},
		[actions, commitScope, staged, unstaged, untracked, conflicts]
	);
	// 提交能力探测
	const canAmendProbe = useCallback(async () => {
		const r = await actions.commitOptions();
		return r?.canAmend === true;
	}, [actions]);
	// 提交后的推送/同步
	const runAfter = useCallback(
		async (action: ScmCommitAction) => {
			if (action === 'commitPush') {
				await actions.push();
			} else if (action === 'commitSync') {
				await actions.sync();
			}
		},
		[actions]
	);
	// 提交 composer
	const composer = useScmCommitComposer({
		shell,
		rootKey: 'main',
		changeCount: staged.length + unstaged.length + untracked.length,
		stagedCount: staged.length,
		buildMessage,
		commit,
		canAmendProbe,
		runAfter,
	});
	// 变基进行中且草稿为空时一次性回填待继续提交信息
	useEffect(() => {
		if (!rebaseActive || rebasePrefilledRef.current) {
			return;
		}
		const message = rebaseCommitMessage?.trim() ?? '';
		if (!message || composer.draft.trim()) {
			return;
		}
		rebasePrefilledRef.current = true;
		composer.setDraft(message);
	}, [rebaseActive, rebaseCommitMessage, composer]);
	/** 提交按钮禁用条件（无暂存但有工作区变更时仍可点击，由提示确认是否全量暂存） */
	const commitDisabled = actions.busy || commitScope.commitCount === 0 || composer.diagnostics.blocked;
	/** 变基中提示消息只读（提交仍可继续） */
	const validation = useMemo(
		() =>
			rebaseActive
				? { severity: 'warning' as const, message: t('scm.validation.rebaseReadonly') }
				: composer.validation,
		[rebaseActive, t, composer.validation]
	);

	/** 主提交动作选择：修补为一次性动作，其余记忆并经智能提交门禁后执行 */
	const handleSelectAction = useCallback(
		(next: ScmCommitPrimaryAction) => {
			if (next === 'commitAmend') {
				void composer.submit({ amend: true });
				return;
			}
			setCommitAction(next);
			composer.requestAction(next);
		},
		[setCommitAction, composer]
	);

	return useMemo(
		() => ({
			...composer,
			commitAction,
			commitDisabled,
			commitActionLabel: scmCommitActionLabel(t, commitAction),
			validation,
			handleSelectAction,
		}),
		[composer, commitAction, commitDisabled, t, validation, handleSelectAction]
	);
}
