/**
 * useExplorerDeleteFlow 单测 — 只读优先、警告不受「不再询问」影响、
 * 动作桥缺失提示、回收站部分失败只重试失败项、执行期 loading。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ExplorerNode } from '../../../../../../agent-chat/src/explorer/explorerModel';
import type { ExplorerRow } from '../../../../../../agent-chat/src/explorer/flattenRows';
import type { ExplorerSelectionState } from '../../../../../../agent-chat/src/explorer/behaviorTable';
import { useExplorerDeleteFlow, type UseExplorerDeleteFlowParams } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerDeleteFlow';
import type { WorkspaceExplorerActions } from '../../../../../../agent-chat/src/explorer/types';

/** 构造树节点 */
function makeNode(rel: string, kind: 'file' | 'dir'): ExplorerNode {
	return {
		rel,
		name: rel.slice(rel.lastIndexOf('/') + 1) || rel,
		kind,
		rootKey: 'rk',
		parent: null,
		children: null,
		loaded: false,
		ignored: false,
		mtimeMs: 0,
	};
}

/** 构造可见行 */
function makeRow(rel: string, kind: 'file' | 'dir' = 'file'): ExplorerRow {
	/** 末段节点 */
	const node = makeNode(rel, kind);
	return { key: `rk:${rel}`, node, depth: 0, trail: [node], isTruncationMarker: false, nestedCount: 0 };
}

/** 全选行的选择状态 */
function selectionOf(rows: ExplorerRow[]): ExplorerSelectionState {
	const keys = rows.map((row) => row.key);
	return { focusKey: keys[0] ?? null, selected: new Set(keys), anchorKey: keys[0] ?? null };
}

/** 构造动作桥（仅删除相关方法用桩） */
function makeActions(over: Partial<WorkspaceExplorerActions> = {}): WorkspaceExplorerActions {
	return {
		trashEntries: jest.fn(async () => true),
		deletePermanentEntries: jest.fn(async () => true),
		...over,
	} as unknown as WorkspaceExplorerActions;
}

/** 构造 hook 参数 */
function makeParams(over: Partial<UseExplorerDeleteFlowParams> = {}) {
	/** 行集合 */
	const rows = [makeRow('a.ts'), makeRow('b.ts')];
	const notifyError = jest.fn();
	const setSelection = jest.fn();
	const actions = makeActions();
	const params: UseExplorerDeleteFlowParams = {
		getRows: () => rows,
		selection: selectionOf(rows),
		actionsOf: () => actions,
		confirmDelete: true,
		filesEnableTrash: true,
		isReadonlyRow: () => false,
		notifyError,
		t: (key: string) => key,
		setSelection,
		...over,
	};
	return { params, rows, notifyError, setSelection, actions };
}

describe('useExplorerDeleteFlow', () => {
	it('只读优先于未保存警告：只读阶段标记 readonlyBlocked 且确认不执行删除', async () => {
		const { params, actions } = makeParams({
			isReadonlyRow: (row) => row.node.rel === 'a.ts',
			isRowDirty: () => true,
		});
		const { result } = renderHook(() => useExplorerDeleteFlow(params));
		act(() => result.current.requestDelete(false));
		expect(result.current.pending).toMatchObject({ stage: 'readonly', hasReadonly: true, readonlyBlocked: true });
		act(() => result.current.confirm());
		expect(actions.trashEntries).not.toHaveBeenCalled();
		expect(actions.deletePermanentEntries).not.toHaveBeenCalled();
	});

	it('关闭删除确认后仍展示未保存警告，确认后直接执行', async () => {
		const { params, actions } = makeParams({
			confirmDelete: false,
			isRowDirty: () => true,
		});
		const { result } = renderHook(() => useExplorerDeleteFlow(params));
		act(() => result.current.requestDelete(false));
		expect(result.current.pending).toMatchObject({ stage: 'unsaved' });
		expect(actions.trashEntries).not.toHaveBeenCalled();
		await act(async () => {
			result.current.continueFromWarning();
		});
		await waitFor(() => expect(actions.trashEntries).toHaveBeenCalledWith(['a.ts', 'b.ts']));
		expect(result.current.pending).toBeNull();
	});

	it('动作桥缺失：提示错误且不抛异常', async () => {
		const { params, notifyError } = makeParams({ actionsOf: () => null });
		const { result } = renderHook(() => useExplorerDeleteFlow(params));
		act(() => result.current.requestDelete(false));
		await act(async () => {
			result.current.confirm();
		});
		await waitFor(() => expect(notifyError).toHaveBeenCalledWith('explorer.errDeleteUnavailable'));
	});

	it('回收站部分失败：只把失败项交给永久删除重试', async () => {
		/** 回收站逐项结果桩 */
		const trashEntriesDetailed = jest.fn(async () => ({
			ok: false,
			succeeded: ['a.ts'],
			failed: ['b.ts'],
			errorCode: 'EBUSY',
		}));
		/** 永久删除逐项结果桩 */
		const deletePermanentDetailed = jest.fn(async () => ({ ok: true, succeeded: ['b.ts'], failed: [] }));
		const actions = makeActions();
		/** 扩展动作桥（逐项结果能力） */
		const extended = {
			...actions,
			trashEntriesDetailed,
			deletePermanentDetailed,
		} as WorkspaceExplorerActions;
		const { params } = makeParams({ actionsOf: () => extended });
		const { result } = renderHook(() => useExplorerDeleteFlow(params));
		act(() => result.current.requestDelete(false));
		await act(async () => {
			result.current.confirm();
		});
		await waitFor(() => expect(result.current.trashFallback?.map((target) => target.rel)).toEqual(['b.ts']));
		// info 降级重试只覆盖失败项
		await act(async () => {
			result.current.retryPermanent();
		});
		await waitFor(() => expect(deletePermanentDetailed).toHaveBeenCalledWith(['b.ts']));
		expect(result.current.trashFallback).toBeNull();
	});

	it('执行期间 executing 为 true，结束后复位', async () => {
		/** 挂起中的删除 resolve */
		let release: (() => void) | null = null;
		/** 挂起 Promise */
		const pending = new Promise<boolean>((resolve) => {
			release = () => resolve(true);
		});
		const { params } = makeParams({ actionsOf: () => makeActions({ trashEntries: jest.fn(() => pending) }) });
		const { result } = renderHook(() => useExplorerDeleteFlow(params));
		act(() => result.current.requestDelete(false));
		act(() => result.current.confirm());
		await waitFor(() => expect(result.current.executing).toBe(true));
		await act(async () => {
			release?.();
			await pending;
		});
		await waitFor(() => expect(result.current.executing).toBe(false));
	});

	it('「不再询问」只在删除确认阶段写回，未保存警告不写回', async () => {
		/** 不再询问写回桩 */
		const onDontAskDelete = jest.fn();
		const { params } = makeParams({ isRowDirty: () => true, onDontAskDelete });
		const { result } = renderHook(() => useExplorerDeleteFlow(params));
		act(() => result.current.requestDelete(false));
		expect(result.current.pending?.stage).toBe('unsaved');
		act(() => result.current.setDontAsk(true));
		await act(async () => {
			result.current.continueFromWarning();
		});
		expect(onDontAskDelete).not.toHaveBeenCalled();
		// info 删除确认阶段勾选后才写回
		act(() => result.current.setDontAsk(true));
		await act(async () => {
			result.current.confirm();
		});
		await waitFor(() => expect(onDontAskDelete).toHaveBeenCalledTimes(1));
	});
});
