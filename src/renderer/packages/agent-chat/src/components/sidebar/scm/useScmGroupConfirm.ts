/**
 * SCM 分组本地确认：丢弃单文件与暂存冲突的待确认状态与弹窗装配。
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../../../i18n';
import type { ScmConfirmModalState } from './ScmGroupModals';
import { buildScmDiscardFileCopy, buildScmStageConflictsCopy } from './scmGroupActions';

/** 待确认操作目标 */
export type ScmGroupConfirmTarget =
	| { kind: 'discard'; rel: string; untracked: boolean }
	| { kind: 'stageConflicts'; rels: readonly string[] };

/** 本地确认 hook 入参 */
export interface ScmGroupConfirmParams {
	/** 国际化函数 */
	t: TFunction;
	/** 是否有写操作进行中 */
	busy: boolean;
	/** 执行丢弃（缺省时不处理该目标） */
	discard?(rel: string): Promise<unknown> | void;
	/** 执行暂存冲突（缺省时不处理该目标） */
	stage?(rels: readonly string[]): Promise<unknown> | void;
}

/** 本地确认 hook 结果 */
export interface ScmGroupConfirm {
	/** 请求丢弃确认 */
	requestDiscard(rel: string, untracked: boolean): void;
	/** 请求暂存冲突确认 */
	requestStageConflicts(rels: readonly string[]): void;
	/** 确认弹窗状态 */
	modal: ScmConfirmModalState | undefined;
}

/** 本地确认 hook */
export function useScmGroupConfirm(params: ScmGroupConfirmParams): ScmGroupConfirm {
	const { t, busy, discard, stage } = params;
	const [target, setTarget] = useState<ScmGroupConfirmTarget | null>(null);
	// 执行器最新引用（调用方可用内联回调，不触发额外重建）
	const discardRef = useRef(discard);
	discardRef.current = discard;
	const stageRef = useRef(stage);
	stageRef.current = stage;

	/** 执行待确认操作并清除确认态 */
	const run = useCallback(async () => {
		const current = target;
		if (!current) {
			return;
		}
		try {
			if (current.kind === 'discard') {
				await discardRef.current?.(current.rel);
			} else {
				await stageRef.current?.(current.rels);
			}
		} finally {
			setTarget(null);
		}
	}, [target]);

	/** 请求丢弃确认 */
	const requestDiscard = useCallback((rel: string, untracked: boolean) => {
		setTarget({ kind: 'discard', rel, untracked });
	}, []);

	/** 请求暂存冲突确认 */
	const requestStageConflicts = useCallback((rels: readonly string[]) => {
		setTarget({ kind: 'stageConflicts', rels: [...rels] });
	}, []);

	// 确认弹窗状态（按目标类型切换文案与按钮）
	const modal = useMemo<ScmConfirmModalState | undefined>(() => {
		if (!target) {
			return undefined;
		}
		const onOk = () => void run();
		const onCancel = () => setTarget(null);
		if (target.kind === 'discard') {
			const copy = buildScmDiscardFileCopy(t, target.rel, target.untracked);
			return {
				open: true,
				title: t('scm.discardConfirmTitle'),
				body: copy.body,
				okText: copy.okText,
				hint: copy.hint,
				busy,
				onOk,
				onCancel,
			};
		}
		const copy = buildScmStageConflictsCopy(t, target.rels.length);
		return {
			open: true,
			title: copy.title,
			body: copy.body,
			busy,
			onOk,
			onCancel,
		};
	}, [target, t, busy, run]);

	return useMemo(
		() => ({ requestDiscard, requestStageConflicts, modal }),
		[requestDiscard, requestStageConflicts, modal],
	);
}
