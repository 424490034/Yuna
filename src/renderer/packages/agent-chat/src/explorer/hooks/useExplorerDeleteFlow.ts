/**
 * useExplorerDeleteFlow — 删除流程状态机：根行保护、前置警告、确认弹窗、执行期 loading 与焦点回退。
 * 目标行来源为当前选中集，但根行（rel='')与截断标记行永远不参与删除。
 * 判定顺序固定为「只读 → 未保存 → 删除确认」，避免用户确认丢失修改后才发现目标不可删。
 */

import { useCallback, useRef, useState } from 'react';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerDeleteBatchResult } from '../deleteDetails';
import { readDeleteDetails } from '../deleteDetails';
import {
	collectDeleteTargets,
	failedDeleteTargets,
	groupDeleteTargets,
	type DeleteGroupResult,
	type DeleteTarget,
} from '../deleteTargets';
import { resolveDeleteFocus } from '../deleteFocus';
import { defaultT } from '../../i18n';
import type { TFunction } from '../../i18n';
import type { WorkspaceExplorerActions } from '../types';

export type { DeleteTarget } from '../deleteTargets';
export { resolveDeleteFocus } from '../deleteFocus';

/** 删除确认阶段（unsaved=未保存警告；readonly=只读警告；confirm=删除确认） */
export type DeleteConfirmStage = 'unsaved' | 'readonly' | 'confirm';

/** 待确认删除状态 */
export type DeleteFlowPending = {
	/** 是否永久删除 */
	permanent: boolean;
	/** 目标行快照 */
	targets: DeleteTarget[];
	/** 当前阶段 */
	stage: DeleteConfirmStage;
	/** 目标中是否包含只读行 */
	hasReadonly: boolean;
	/** 只读阻断标记（true 时确认阶段只允许关闭，不得执行删除） */
	readonlyBlocked: boolean;
	/** 「不再询问」勾选状态 */
	dontAsk: boolean;
};

/** hook 入参（行数据与动作桥由树层注入） */
export type UseExplorerDeleteFlowParams = {
	/** 取当前可见行（执行期读最新值） */
	getRows: () => ExplorerRow[];
	/** 当前选择状态 */
	selection: ExplorerSelectionState;
	/** 按根解析动作桥 */
	actionsOf: (rootKey: string) => WorkspaceExplorerActions | null;
	/** 是否启用删除确认（false 时跳过删除确认，但保留只读/未保存警告） */
	confirmDelete: boolean;
	/** 是否使用回收站（files.enableTrash；false 时删除默认走永久删除） */
	filesEnableTrash?: boolean;
	/** 行级只读判定（含只读根） */
	isReadonlyRow: (row: ExplorerRow) => boolean;
	/** 行级未保存修改判定（缺省跳过） */
	isRowDirty?: (row: ExplorerRow) => boolean;
	/** 「不再询问」写回回调（缺省不展示复选框） */
	onDontAskDelete?: () => void;
	/** 错误提示通道（动作桥不可用时不得静默） */
	notifyError?: (msg: string) => void;
	/** 翻译函数（缺省使用内置中文文案） */
	t?: TFunction;
	/** 焦点回退写入通道 */
	setSelection: (selection: ExplorerSelectionState) => void;
};

/** hook 产出 */
export type UseExplorerDeleteFlowResult = {
	/** 待确认状态（null=无弹窗） */
	pending: DeleteFlowPending | null;
	/** 执行中（确认按钮 loading） */
	executing: boolean;
	/** 请求删除（键盘/菜单统一入口） */
	requestDelete: (permanent: boolean) => void;
	/** 更新「不再询问」勾选 */
	setDontAsk: (value: boolean) => void;
	/** 未保存警告确认后进入下一阶段 */
	continueFromWarning: () => void;
	/** 取消删除 */
	cancel: () => void;
	/** 确认删除 */
	confirm: () => void;
	/** 回收站删除失败待永久删除重试的目标（仅失败项；null=无） */
	trashFallback: DeleteTarget[] | null;
	/** 确认永久删除重试 */
	retryPermanent: () => void;
	/** 取消永久删除重试 */
	dismissTrashFallback: () => void;
};

/** 布尔删除结果包装为逐项结果（动作桥未提供逐项能力时的回退） */
function wrapBooleanResult(rels: string[], ok: boolean): ExplorerDeleteBatchResult {
	return { ok, succeeded: ok ? [...rels] : [], failed: ok ? [] : [...rels] };
}

/**
 * 删除流程 hook。
 * @param params 行数据/选择/动作桥/确认配置
 */
export function useExplorerDeleteFlow(params: UseExplorerDeleteFlowParams): UseExplorerDeleteFlowResult {
	/** 待确认状态 */
	const [pending, setPending] = useState<DeleteFlowPending | null>(null);
	/** 执行中标记 */
	const [executing, setExecuting] = useState(false);
	/** 回收站失败待永久删除重试的目标 */
	const [trashFallback, setTrashFallback] = useState<DeleteTarget[] | null>(null);
	/** 最新入参快照（执行期读取，避免闭包过期） */
	const paramsRef = useRef(params);
	paramsRef.current = params;
	/** 执行中同步标记（防重复提交） */
	const executingRef = useRef(false);

	/** 按根执行删除并归并逐项结果（动作桥缺失时提示且计为失败） */
	const executeGroup = useCallback(
		async (
			rootKey: string,
			groupTargets: DeleteTarget[],
			permanent: boolean,
		): Promise<DeleteGroupResult> => {
			/** 该组相对路径 */
			const rels = groupTargets.map((target) => target.rel);
			/** 动作桥 */
			const actions = paramsRef.current.actionsOf(rootKey);
			if (!actions) {
				// info 动作桥不可用必须显式提示，不得静默吞掉删除意图
				paramsRef.current.notifyError?.((paramsRef.current.t ?? defaultT)('explorer.errDeleteUnavailable'));
				return { rootKey, targets: groupTargets, result: wrapBooleanResult(rels, false) };
			}
			/** 逐项结果能力（缺省回退布尔签名） */
			const details = readDeleteDetails(actions);
			if (details) {
				const result = permanent
					? await details.deletePermanentDetailed(rels)
					: await details.trashEntriesDetailed(rels);
				return { rootKey, targets: groupTargets, result };
			}
			const ok = permanent
				? await actions.deletePermanentEntries(rels)
				: await actions.trashEntries(rels);
			return { rootKey, targets: groupTargets, result: wrapBooleanResult(rels, ok) };
		},
		[],
	);

	/** 执行删除（按根分组；多根并行；全部成功后回退焦点） */
	const execute = useCallback(
		async (permanent: boolean, targets: DeleteTarget[]) => {
			if (executingRef.current) {
				return;
			}
			executingRef.current = true;
			setExecuting(true);
			try {
				const results = await Promise.all(
					[...groupDeleteTargets(targets).entries()].map(([rootKey, groupTargets]) =>
						executeGroup(rootKey, groupTargets, permanent),
					),
				);
				/** 失败目标（回收站降级只重试这些） */
				const failed = failedDeleteTargets(results);
				if (failed.length === 0) {
					// info 全部成功才回退焦点（部分失败保留现状，出错行仍可见）
					const focusKey = resolveDeleteFocus(
						paramsRef.current.getRows(),
						new Set(targets.map((target) => target.key)),
					);
					if (focusKey) {
						paramsRef.current.setSelection({ focusKey, selected: new Set([focusKey]), anchorKey: focusKey });
					}
					return;
				}
				// info 回收站部分/全部失败：仅把失败项交给永久删除降级确认
				if (!permanent) {
					setTrashFallback(failed);
				}
			} finally {
				executingRef.current = false;
				setExecuting(false);
			}
		},
		[executeGroup],
	);

	/** 请求删除：根行/截断行排除 → 只读优先 → 未保存警告 → 删除确认 */
	const requestDelete = useCallback(
		(permanent: boolean) => {
			/** 可删目标与对应行 */
			const { targets, targetRows } = collectDeleteTargets(
				paramsRef.current.getRows(),
				paramsRef.current.selection,
			);
			if (targets.length === 0) {
				return;
			}
			// info files.enableTrash=false：默认删除动作等价永久删除
			const effectivePermanent = permanent || paramsRef.current.filesEnableTrash === false;
			// info 只读优先判定：避免用户确认丢失修改后才发现目标不可删
			if (targetRows.some((row) => paramsRef.current.isReadonlyRow(row))) {
				setPending({
					permanent: effectivePermanent,
					targets,
					stage: 'readonly',
					hasReadonly: true,
					readonlyBlocked: true,
					dontAsk: false,
				});
				return;
			}
			/** 目标中是否含未保存修改 */
			const hasDirty = targetRows.some((row) => paramsRef.current.isRowDirty?.(row) === true);
			// info 「不再询问」只跳过删除确认，未保存警告仍必须展示
			if (!paramsRef.current.confirmDelete) {
				if (hasDirty) {
					setPending({
						permanent: effectivePermanent,
						targets,
						stage: 'unsaved',
						hasReadonly: false,
						readonlyBlocked: false,
						dontAsk: false,
					});
					return;
				}
				void execute(effectivePermanent, targets);
				return;
			}
			setPending({
				permanent: effectivePermanent,
				targets,
				stage: hasDirty ? 'unsaved' : 'confirm',
				hasReadonly: false,
				readonlyBlocked: false,
				dontAsk: false,
			});
		},
		[execute],
	);

	/** 未保存警告确认：关闭确认时直接执行，否则进入删除确认（只读警告不可继续） */
	const continueFromWarning = useCallback(() => {
		const current = pending;
		if (!current || current.hasReadonly) {
			return;
		}
		if (!paramsRef.current.confirmDelete) {
			setPending(null);
			void execute(current.permanent, current.targets);
			return;
		}
		setPending({ ...current, stage: 'confirm' });
	}, [pending, execute]);

	/** 更新「不再询问」勾选 */
	const setDontAsk = useCallback((value: boolean) => {
		setPending((prev) => (prev ? { ...prev, dontAsk: value } : prev));
	}, []);

	/** 取消删除（执行中忽略） */
	const cancel = useCallback(() => {
		if (executingRef.current) {
			return;
		}
		setPending(null);
	}, []);

	/** 确认删除：仅删除确认阶段生效；只读阻断时拒绝执行 */
	const confirm = useCallback(() => {
		const current = pending;
		if (!current || current.stage !== 'confirm' || current.readonlyBlocked || executingRef.current) {
			return;
		}
		// info 「不再询问」只影响删除确认（不影响只读/未保存警告）
		if (current.dontAsk && !current.permanent) {
			paramsRef.current.onDontAskDelete?.();
		}
		void execute(current.permanent, current.targets).finally(() => setPending(null));
	}, [pending, execute]);

	/** 确认永久删除重试（只针对回收站失败项；执行期 loading 由 executing 暴露） */
	const retryPermanent = useCallback(() => {
		const targets = trashFallback;
		setTrashFallback(null);
		if (targets && targets.length > 0) {
			void execute(true, targets);
		}
	}, [trashFallback, execute]);

	/** 取消永久删除重试 */
	const dismissTrashFallback = useCallback(() => setTrashFallback(null), []);

	return {
		pending,
		executing,
		requestDelete,
		setDontAsk,
		continueFromWarning,
		cancel,
		confirm,
		trashFallback,
		retryPermanent,
		dismissTrashFallback,
	};
}
