/**
 * useExplorerInlineEdit — 内联编辑状态机 hook：新建文件/新建文件夹/重命名共用同一输入行。
 * Enter/失焦提交（B5.4）、Escape 取消、提交失败保持编辑态可重试；空名提交前拦截并显示错误。
 */

import { useCallback, useRef, useState } from 'react';
import type { ExplorerInlineEdit } from './types';
import { validateEntryName } from './nameValidation';

/** hook 参数（提交回调由组件层注入，接既有动作桥；rootKey=编辑条目所属根键） */
export type UseExplorerInlineEditParams = {
	/** 新建提交：成功返回 true（rootKey=目标根键，多根树必传） */
	onCommitNew: (rootKey: string, parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 重命名提交：成功返回 true（rootKey=条目所属根键） */
	onCommitRename: (rootKey: string, rel: string, isDir: boolean, nextName: string) => Promise<boolean>;
	/** 同级既有名集合解析（冲突校验用；新建取目标父目录子名，重命名取其父目录子名） */
	getSiblingNames?: (edit: Exclude<ExplorerInlineEdit, null>) => ReadonlySet<string>;
};

/** hook 产出（edit 状态 + 输入框 ref + 提交/取消 + 草稿名与错误） */
export type UseExplorerInlineEditResult = {
	/** 当前编辑态（null=关闭） */
	edit: ExplorerInlineEdit;
	/** 开启编辑（新建或重命名） */
	begin: (e: Exclude<ExplorerInlineEdit, null>) => void;
	/** 取消编辑 */
	cancel: () => void;
	/** 提交（Enter/失焦共用） */
	commit: () => void;
	/** 输入框 ref（begin 后聚焦由组件层 effect 处理） */
	inputRef: React.RefObject<HTMLInputElement | null>;
	/** 提交前校验错误文案 */
	errorMessage: string | null;
	/** 草稿名 */
	draftName: string;
	/** 更新草稿名（清错误） */
	setDraftName: (n: string) => void;
};

/**
 * 内联编辑状态机 hook。
 * @param p 提交回调注入
 */
export function useExplorerInlineEdit(p: UseExplorerInlineEditParams): UseExplorerInlineEditResult {
	/** 当前编辑态 */
	const [edit, setEdit] = useState<ExplorerInlineEdit>(null);
	/** 草稿名 */
	const [draftName, setDraftNameState] = useState('');
	/** 提交前校验错误 */
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	/** 输入框 ref */
	const inputRef = useRef<HTMLInputElement>(null);
	/** 提交中标记（防重入） */
	const committingRef = useRef(false);
	/** 回调快照（避免 effect 依赖） */
	const callbacksRef = useRef(p);
	callbacksRef.current = p;

	/** 开启编辑（重置草稿与错误） */
	const begin = useCallback((e: Exclude<ExplorerInlineEdit, null>) => {
		setEdit(e);
		setDraftNameState(e.kind === 'rename' ? e.initial : '');
		setErrorMessage(null);
	}, []);

	/** 取消编辑 */
	const cancel = useCallback(() => {
		setEdit(null);
		setDraftNameState('');
		setErrorMessage(null);
		committingRef.current = false;
	}, []);

	/** 提交（Enter/失焦共用）：保留原名放行 → 空名/冲突/非法名校验 → 分派回调 → 成功关闭/失败保持 */
	const commit = useCallback(() => {
		if (committingRef.current) {
			return;
		}
		const current = edit;
		if (!current) {
			return;
		}
		const trimmed = draftName.trim();
		// 重命名保留原名：不发起重命名直接关闭（VS Code name !== item.name 才查重）
		if (current.kind === 'rename' && trimmed === current.initial) {
			setEdit(null);
			setDraftNameState('');
			setErrorMessage(null);
			return;
		}
		// 提交前校验（空名/同名冲突/非法名拦截；文案与 VS Code 一致）
		const existing = callbacksRef.current.getSiblingNames?.(current) ?? new Set<string>();
		const validationKind = current.kind === 'new-dir' || (current.kind === 'rename' && current.isDir) ? 'dir' : 'file';
		const validation = validateEntryName(trimmed, existing, validationKind);
		if (!validation.ok) {
			setErrorMessage(validation.message);
			return;
		}
		committingRef.current = true;
		/** 提交完成后收口（成功关闭，失败保持编辑态） */
		const finish = (ok: boolean) => {
			committingRef.current = false;
			if (ok) {
				setEdit(null);
				setDraftNameState('');
				setErrorMessage(null);
			}
		};
		if (current.kind === 'rename') {
			void callbacksRef.current.onCommitRename(current.rootKey, current.rel, current.isDir, trimmed).then(finish);
		} else {
			void callbacksRef.current
				.onCommitNew(current.rootKey, current.parentRel, trimmed, current.kind === 'new-dir' ? 'dir' : 'file')
				.then(finish);
		}
	}, [edit, draftName]);

	/** 更新草稿名（同步清错误） */
	const setDraftName = useCallback((n: string) => {
		setDraftNameState(n);
		setErrorMessage(null);
	}, []);

	return { edit, begin, cancel, commit, inputRef, errorMessage, draftName, setDraftName };
}
