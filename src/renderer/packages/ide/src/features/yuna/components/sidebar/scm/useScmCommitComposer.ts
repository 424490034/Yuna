/**
 * SCM 提交输入 composer：草稿、历史浏览、诊断、AI 生成与提交动作收口。
 *
 * 提交与后续动作由调用方注入，主项目与参考根共享同一套输入交互。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../i18n';
import { useScmViewPrefs } from '../../../hooks/useScmViewPrefs';
import { notifyScmError } from '../../../hooks/useScmErrorToast';
import { useCommitMessageHistory } from '../../../hooks/useCommitMessageHistory';
import { useCommitInputDiagnostics, type CommitDiagnosticsResult } from '../../../hooks/useCommitInputDiagnostics';
import type { ScmCommitOptions } from '../../../hooks/useScmWriteActions';
import type { ScmCommitAction } from '../../../hooks/useScmCommitAction';
import { mapScmCommitValidation } from './scmGroupActions';
import type { ScmCommitValidation } from './ScmCommitInput';
import type { ScmCommitOnceAction } from './types';

type Shell = NonNullable<Window['yunaShell']>;

/** 提交 composer 入参 */
export interface ScmCommitComposerParams {
	/** shell 通道 */
	shell: Shell | undefined;
	/** 仓库根键 */
	rootKey: string;
	/** 变更文件数（诊断规模） */
	changeCount: number;
	/** 已暂存文件数（用于智能提交门禁；缺省视为未知） */
	stagedCount?: number;
	/** 空消息自动生成 */
	buildMessage(): string;
	/** 执行提交（返回是否成功） */
	commit(message: string, options: ScmCommitOptions | undefined): Promise<boolean>;
	/** 提交能力探测（缺省视为不可修补） */
	canAmendProbe?(): Promise<boolean>;
	/** 提交成功后的推送/同步 */
	runAfter?(action: ScmCommitAction): Promise<unknown> | void;
}

/** 提交 composer 结果 */
export interface ScmCommitComposer {
	/** 提交信息草稿 */
	draft: string;
	/** 更新草稿 */
	setDraft(value: string): void;
	/** 诊断结果 */
	diagnostics: CommitDiagnosticsResult;
	/** 输入框校验提示 */
	validation: ScmCommitValidation | null;
	/** 是否允许修补上次提交 */
	canAmend: boolean;
	/** 智能提交被禁用且暂存区为空（主提交按钮需置灰） */
	smartCommitBlocked: boolean;
	/** AI 生成请求态 */
	generating: boolean;
	/** 生成提交信息 */
	generate(): Promise<void>;
	/** 提交（options 为一次性动作） */
	submit(options?: ScmCommitOptions): Promise<boolean>;
	/** 执行一次性提交动作（不改变记忆动作） */
	submitOnce(action: ScmCommitOnceAction): Promise<boolean>;
	/** 按记忆动作提交并在成功后推送/同步 */
	runAction(action: ScmCommitAction): Promise<void>;
	/** 浏览上一条历史提交信息 */
	historyPrevious(): void;
	/** 浏览下一条历史提交信息 */
	historyNext(): void;
}

/** 提交 composer hook */
export function useScmCommitComposer(params: ScmCommitComposerParams): ScmCommitComposer {
	const { shell, rootKey, changeCount, stagedCount, buildMessage, commit, canAmendProbe, runAfter } = params;
	const { t } = useI18n();
	// 提交相关视图偏好：署名、提交后动作与智能提交门禁
	const { alwaysSignOff, postCommitCommand, enableSmartCommit } = useScmViewPrefs();
	// 提交信息草稿
	const [draft, setDraft] = useState('');
	// 提交信息历史（↑/↓ 切换最近提交消息）
	const { browse, reset } = useCommitMessageHistory(shell, rootKey);
	// 提交诊断（超长行阻断，大仓库警告仅提示）
	const diagnostics = useCommitInputDiagnostics(draft, changeCount, t);
	// 是否允许修补上次提交
	const [canAmend, setCanAmend] = useState(false);
	// AI 生成请求态
	const [generating, setGenerating] = useState(false);
	// 智能提交门禁：暂存区为空且未启用智能提交时禁止主提交（避免静默全量暂存）
	const smartCommitBlocked = useMemo(
		() => stagedCount === 0 && changeCount > 0 && !enableSmartCommit,
		[stagedCount, changeCount, enableSmartCommit]
	);

	// 提交能力探测：仅首次与探测函数变化时执行
	useEffect(() => {
		if (!canAmendProbe) {
			return;
		}
		let cancelled = false;
		void (async () => {
			try {
				const can = await canAmendProbe();
				if (!cancelled) {
					setCanAmend(can);
				}
			} catch {
				// 探测失败保持不可修补（不阻断普通提交）
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [canAmendProbe]);

	/** AI 生成提交信息：成功填入草稿，失败经统一 SCM 错误提示 */
	const generate = useCallback(async () => {
		if (generating || !shell || changeCount === 0) {
			return;
		}
		setGenerating(true);
		try {
			const r = (await shell.invoke('git:generateCommitMessage', { rootKey })) as {
				ok?: boolean;
				message?: string;
				error?: string;
			};
			if (r?.ok && typeof r.message === 'string' && r.message.trim()) {
				setDraft(r.message.trim());
			} else if (r?.error === 'no-model-config') {
				notifyScmError({
					error: 'commit-model-not-configured',
					message: t('scm.error.commit-model-not-configured'),
					rootKey,
				});
			} else {
				notifyScmError({ error: r?.error ?? 'unknown', message: t('scm.error.generate-failed'), rootKey });
			}
		} catch {
			notifyScmError({ error: 'generate-failed', message: t('scm.error.generate-failed'), rootKey });
		} finally {
			setGenerating(false);
		}
	}, [generating, shell, changeCount, rootKey, t]);

	/** 提交：留空自动生成（修补时允许留空沿用原信息）；成功后清空草稿并重置历史 */
	const submit = useCallback(
		async (options?: ScmCommitOptions): Promise<boolean> => {
			if (diagnostics.blocked) {
				return false;
			}
			// 无任何变更时不触发提交（输入框保持可编辑，仅提交动作不可用）
			if (stagedCount === 0 && changeCount === 0) {
				return false;
			}
			const amend = options?.amend === true;
			// 智能提交被禁用时拒绝普通提交（显式“提交全部”与修补不受影响）
			if (smartCommitBlocked && !amend && options?.all !== true) {
				return false;
			}
			// 未显式指定署名时按设置自动追加 sign-off
			const effectiveOptions =
				alwaysSignOff && options?.signoff === undefined ? { ...(options ?? {}), signoff: true } : options;
			const message = amend && !draft.trim() ? '' : draft.trim() || buildMessage();
			const ok = await commit(message, effectiveOptions);
			if (ok) {
				setDraft('');
				reset();
			}
			return ok;
		},
		[diagnostics.blocked, smartCommitBlocked, stagedCount, changeCount, draft, buildMessage, commit, reset, alwaysSignOff],
	);

	/** 一次性提交动作 → 提交选项映射（修补沿用暂存区语义） */
	const submitOnce = useCallback(
		async (action: ScmCommitOnceAction): Promise<boolean> => {
			switch (action) {
				case 'commitAmend':
					return submit({ amend: true });
				case 'commitSignoff':
					return submit({ signoff: true });
				case 'commitAll':
					return submit({ all: true });
				case 'commitNoVerify':
					return submit({ noVerify: true });
			}
		},
		[submit],
	);

	/** 按记忆动作提交：成功后按动作继续推送/同步（普通提交遵循提交后动作设置） */
	const runAction = useCallback(
		async (action: ScmCommitAction) => {
			const ok = await submit();
			if (!ok) {
				return;
			}
			if (action === 'commitPush' || action === 'commitSync') {
				await runAfter?.(action);
				return;
			}
			// 普通提交：按设置追加推送或同步
			if (action === 'commit') {
				if (postCommitCommand === 'push') {
					await runAfter?.('commitPush');
				} else if (postCommitCommand === 'sync') {
					await runAfter?.('commitSync');
				}
			}
		},
		[submit, runAfter, postCommitCommand],
	);

	/** 浏览上一条历史提交信息 */
	const historyPrevious = useCallback(() => {
		void browse(1, draft).then((message) => {
			if (message !== null) {
				setDraft(message);
			}
		});
	}, [browse, draft]);

	/** 浏览下一条历史提交信息 */
	const historyNext = useCallback(() => {
		void browse(-1, draft).then((message) => {
			if (message !== null) {
				setDraft(message);
			}
		});
	}, [browse, draft]);

	// 输入框校验提示（首个 error 优先）
	const validation = useMemo(() => mapScmCommitValidation(diagnostics), [diagnostics]);

	return useMemo(
		() => ({
			draft,
			setDraft,
			diagnostics,
			validation,
			canAmend,
			smartCommitBlocked,
			generating,
			generate,
			submit,
			submitOnce,
			runAction,
			historyPrevious,
			historyNext,
		}),
		[draft, diagnostics, validation, canAmend, smartCommitBlocked, generating, generate, submit, submitOnce, runAction, historyPrevious, historyNext],
	);
}
