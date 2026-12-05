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
import { useCommitInputDiagnostics, type BackendCommitValidation, type CommitDiagnosticsResult } from '../../../hooks/useCommitInputDiagnostics';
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
	/** 执行提交（返回是否成功） */
	commit(message: string, options: ScmCommitOptions | undefined): Promise<boolean>;
	/** 提交能力探测（缺省视为不可修补） */
	canAmendProbe?(): Promise<boolean>;
	/** 提交成功后的推送/同步 */
	runAfter?(action: ScmCommitAction): Promise<unknown> | void;
}

/** 智能提交提示（无暂存变更时确认是否全量暂存并提交） */
export interface ScmSmartCommitPromptState {
	/** 是否展示 */
	open: boolean;
	/** 提交执行中 */
	busy: boolean;
	/** 是：暂存全部并提交 */
	onYes(): void;
	/** 始终：启用智能提交后暂存全部并提交 */
	onAlways(): void;
	/** 从不：关闭智能提交提示 */
	onNever(): void;
	/** 取消 */
	onCancel(): void;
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
	/** 智能提交被禁用且暂存区为空（提交守卫使用，不再置灰按钮） */
	smartCommitBlocked: boolean;
	/** 无暂存变更时的智能提交提示（无提示时为 undefined） */
	smartCommitPrompt?: ScmSmartCommitPromptState;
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
	/** 请求提交：无暂存变更时按需弹出智能提交提示 */
	requestAction(action: ScmCommitAction): void;
	/** 按记忆动作显式全量暂存提交并执行提交后动作 */
	runActionAll(action: ScmCommitAction): Promise<void>;
	/** 浏览上一条历史提交信息 */
	historyPrevious(): void;
	/** 浏览下一条历史提交信息 */
	historyNext(): void;
}

/** 从后端响应中收窄字符串数组字段 */
function toStringList(value: unknown[] | undefined): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string')
		: [];
}

/** 提交 composer hook */
export function useScmCommitComposer(params: ScmCommitComposerParams): ScmCommitComposer {
	const { shell, rootKey, changeCount, stagedCount, commit, canAmendProbe, runAfter } = params;
	const { t } = useI18n();
	// 提交相关视图偏好：署名、提交后动作与智能提交门禁
	const {
		alwaysSignOff,
		postCommitCommand,
		enableSmartCommit,
		suggestSmartCommit,
		setSuggestSmartCommit,
		setEnableSmartCommit,
	} = useScmViewPrefs();
	// 提交信息草稿
	const [draft, setDraft] = useState('');
	// 后端校验摘要（AI 生成后回填，用户编辑草稿时清除）
	const [backendValidation, setBackendValidation] = useState<BackendCommitValidation | undefined>();
	// 待确认的智能提交动作（null = 无提示）
	const [smartPromptAction, setSmartPromptAction] = useState<ScmCommitAction | null>(null);
	// 智能提交提示执行中
	const [smartPromptBusy, setSmartPromptBusy] = useState(false);
	// 提交信息历史（↑/↓ 切换最近提交消息）
	const { browse, reset } = useCommitMessageHistory(shell, rootKey);
	// 提交诊断（超长行阻断，大仓库警告与后端校验摘要合并展示）
	const diagnostics = useCommitInputDiagnostics(draft, changeCount, t, backendValidation);
	// 更新草稿并清除上一轮生成的校验摘要
	const updateDraft = useCallback((value: string) => {
		setDraft(value);
		setBackendValidation(undefined);
	}, []);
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
				validation?: { errors?: unknown[]; warnings?: unknown[] };
			};
			if (r?.ok && typeof r.message === 'string' && r.message.trim()) {
				setDraft(r.message.trim());
				const errors = toStringList(r.validation?.errors);
				const warnings = toStringList(r.validation?.warnings);
				setBackendValidation(
					errors.length > 0 || warnings.length > 0 ? { errors, warnings } : undefined,
				);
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

	/** 提交：空消息阻止提交（修补时允许留空沿用原信息）；成功后清空草稿并重置历史 */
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
			// 草稿为空且非修补时不再自动生成，提示用户补全提交信息
			if (!amend && !draft.trim()) {
				notifyScmError({
					error: 'commit-message-required',
					message: t('scm.error.commitMessageRequired'),
					rootKey,
				});
				return false;
			}
			// 智能提交被禁用时拒绝普通提交（显式“提交全部”与修补不受影响）
			if (smartCommitBlocked && !amend && options?.all !== true) {
				return false;
			}
			// 未显式指定署名时按设置自动追加 sign-off
			const effectiveOptions =
				alwaysSignOff && options?.signoff === undefined ? { ...(options ?? {}), signoff: true } : options;
			// 修补提交留空时沿用原提交信息
			const message = amend && !draft.trim() ? '' : draft.trim();
			const ok = await commit(message, effectiveOptions);
			if (ok) {
				setDraft('');
				setBackendValidation(undefined);
				reset();
			}
			return ok;
		},
		[diagnostics.blocked, smartCommitBlocked, stagedCount, changeCount, draft, commit, reset, alwaysSignOff, t, rootKey],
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

	/** 按记忆动作显式全量暂存提交：提交成功后沿用 runAction 的推送/同步规则 */
	const runActionAll = useCallback(
		async (action: ScmCommitAction) => {
			const ok = await submit({ all: true });
			if (!ok) {
				return;
			}
			if (action === 'commitPush' || action === 'commitSync') {
				await runAfter?.(action);
				return;
			}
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

	/** 确认智能提交提示：是/始终全量提交，从不关闭提示，取消直接返回 */
	const confirmSmartPrompt = useCallback(
		(kind: 'yes' | 'always' | 'never' | 'cancel') => {
			const action = smartPromptAction;
			if (!action) {
				return;
			}
			if (kind === 'cancel') {
				setSmartPromptAction(null);
				return;
			}
			if (kind === 'never') {
				setSuggestSmartCommit(false);
				setSmartPromptAction(null);
				return;
			}
			if (kind === 'always') {
				setEnableSmartCommit(true);
			}
			setSmartPromptBusy(true);
			void (async () => {
				try {
					await runActionAll(action);
				} finally {
					setSmartPromptBusy(false);
					setSmartPromptAction(null);
				}
			})();
		},
		[smartPromptAction, runActionAll, setSuggestSmartCommit, setEnableSmartCommit],
	);

	/** 请求提交：无暂存变更时按智能提交设置弹出提示或直接返回 */
	const requestAction = useCallback(
		(action: ScmCommitAction) => {
			if (smartCommitBlocked) {
				if (!suggestSmartCommit) {
					return;
				}
				setSmartPromptAction(action);
				return;
			}
			void runAction(action);
		},
		[smartCommitBlocked, suggestSmartCommit, runAction],
	);

	/** 智能提交提示状态（仅在待确认时提供） */
	const smartCommitPrompt = useMemo<ScmSmartCommitPromptState | undefined>(
		() =>
			smartPromptAction
				? {
						open: true,
						busy: smartPromptBusy,
						onYes: () => confirmSmartPrompt('yes'),
						onAlways: () => confirmSmartPrompt('always'),
						onNever: () => confirmSmartPrompt('never'),
						onCancel: () => confirmSmartPrompt('cancel'),
					}
				: undefined,
		[smartPromptAction, smartPromptBusy, confirmSmartPrompt],
	);

	/** 浏览上一条历史提交信息 */
	const historyPrevious = useCallback(() => {
		void browse(1, draft).then((message) => {
			if (message !== null) {
				updateDraft(message);
			}
		});
	}, [browse, draft, updateDraft]);

	/** 浏览下一条历史提交信息 */
	const historyNext = useCallback(() => {
		void browse(-1, draft).then((message) => {
			if (message !== null) {
				updateDraft(message);
			}
		});
	}, [browse, draft, updateDraft]);

	// 输入框校验提示（首个 error 优先）
	const validation = useMemo(() => mapScmCommitValidation(diagnostics), [diagnostics]);

	return useMemo(
		() => ({
			draft,
			setDraft: updateDraft,
			diagnostics,
			validation,
			canAmend,
			smartCommitBlocked,
			smartCommitPrompt,
			generating,
			generate,
			submit,
			submitOnce,
			runAction,
			requestAction,
			runActionAll,
			historyPrevious,
			historyNext,
		}),
		[
			draft,
			updateDraft,
			diagnostics,
			validation,
			canAmend,
			smartCommitBlocked,
			smartCommitPrompt,
			generating,
			generate,
			submit,
			submitOnce,
			runAction,
			requestAction,
			runActionAll,
			historyPrevious,
			historyNext,
		],
	);
}
