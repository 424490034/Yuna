/**
 * useExplorerUndoKeys 单测 — 撤销/重做成功后刷新树，空栈/重入/失败不刷新。
 */

import { act, renderHook } from '@testing-library/react';
import { peekExplorerUndoEntry, redoExplorerAction, undoExplorerAction } from '../../../../../../agent-chat/src/explorer/explorerUndoJournal';
import { useExplorerUndoKeys } from '../../../../../../agent-chat/src/explorer/useExplorerUndoKeys';

jest.mock('../../../../../../agent-chat/src/explorer/explorerUndoJournal', () => ({
	undoExplorerAction: jest.fn(),
	redoExplorerAction: jest.fn(),
	peekExplorerUndoEntry: jest.fn(() => null),
	peekExplorerRedoEntry: jest.fn(() => null),
}));

/** 撤销执行桩 */
const undoMock = undoExplorerAction as jest.MockedFunction<typeof undoExplorerAction>;
/** 重做执行桩 */
const redoMock = redoExplorerAction as jest.MockedFunction<typeof redoExplorerAction>;
/** 撤销栈顶读取桩 */
const peekUndoMock = peekExplorerUndoEntry as jest.MockedFunction<typeof peekExplorerUndoEntry>;

beforeEach(() => {
	jest.clearAllMocks();
});

describe('useExplorerUndoKeys', () => {
	it('撤销成功后重拉树数据', async () => {
		undoMock.mockResolvedValue({ status: 'done', label: '新建 a.ts' });
		/** 刷新桩 */
		const refresh = jest.fn();
		const { result } = renderHook(() => useExplorerUndoKeys({ refresh }));
		await act(async () => {
			result.current.runUndo();
		});
		expect(undoMock).toHaveBeenCalledTimes(1);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('重做成功后重拉树数据', async () => {
		redoMock.mockResolvedValue({ status: 'done', label: '重命名 a.ts' });
		/** 刷新桩 */
		const refresh = jest.fn();
		const { result } = renderHook(() => useExplorerUndoKeys({ refresh }));
		await act(async () => {
			result.current.runRedo();
		});
		expect(redoMock).toHaveBeenCalledTimes(1);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('enableUndo=false 时不执行撤销', () => {
		/** 刷新桩 */
		const refresh = jest.fn();
		const { result } = renderHook(() => useExplorerUndoKeys({ refresh, enabled: false }));
		act(() => {
			result.current.runUndo();
		});
		expect(undoMock).not.toHaveBeenCalled();
	});

	it('confirmUndo=verbose 时先进入待确认态', () => {
		peekUndoMock.mockReturnValue({
			id: 1,
			kind: 'rename',
			rootKey: 'main',
			label: '重命名 a.ts',
			itemCount: 1,
			undo: async () => true,
			redo: async () => true,
		});
		/** 刷新桩 */
		const refresh = jest.fn();
		const { result } = renderHook(() => useExplorerUndoKeys({ refresh, confirmUndo: 'verbose' }));
		act(() => {
			result.current.runUndo();
		});
		expect(undoMock).not.toHaveBeenCalled();
		expect(result.current.pendingConfirm).toMatchObject({ action: 'undo', label: '重命名 a.ts' });
		act(() => {
			result.current.confirmPending();
		});
		expect(undoMock).toHaveBeenCalledTimes(1);
	});

	it('confirmUndo=default 时单条直接执行、批量需确认', () => {
		peekUndoMock.mockReturnValue({
			id: 2,
			kind: 'move',
			rootKey: 'main',
			label: '移动 3 个项目',
			itemCount: 3,
			undo: async () => true,
			redo: async () => true,
		});
		/** 刷新桩 */
		const refresh = jest.fn();
		const { result } = renderHook(() => useExplorerUndoKeys({ refresh, confirmUndo: 'default' }));
		act(() => {
			result.current.runUndo();
		});
		expect(undoMock).not.toHaveBeenCalled();
		expect(result.current.pendingConfirm).toMatchObject({ count: 3 });
	});

	it('confirmUndo=light 时单条与批量均直接执行（不进待确认态）', async () => {
		peekUndoMock.mockReturnValue({
			id: 3,
			kind: 'move',
			rootKey: 'main',
			label: '移动 5 个项目',
			itemCount: 5,
			undo: async () => true,
			redo: async () => true,
		});
		undoMock.mockResolvedValue({ status: 'done', label: '移动 5 个项目' });
		/** 刷新桩 */
		const refresh = jest.fn();
		const { result } = renderHook(() => useExplorerUndoKeys({ refresh, confirmUndo: 'light' }));
		await act(async () => {
			result.current.runUndo();
		});
		// info 批量在 light 档也不弹确认，直接执行
		expect(result.current.pendingConfirm).toBeNull();
		expect(undoMock).toHaveBeenCalledTimes(1);
		expect(refresh).toHaveBeenCalledTimes(1);
	});

	it('空栈/重入/失败不刷新', async () => {
		/** 刷新桩 */
		const refresh = jest.fn();
		const { result } = renderHook(() => useExplorerUndoKeys({ refresh }));
		undoMock.mockResolvedValueOnce({ status: 'empty' });
		await act(async () => {
			result.current.runUndo();
		});
		undoMock.mockResolvedValueOnce({ status: 'busy' });
		await act(async () => {
			result.current.runUndo();
		});
		undoMock.mockResolvedValueOnce({ status: 'failed', label: 'x' });
		await act(async () => {
			result.current.runUndo();
		});
		expect(refresh).not.toHaveBeenCalled();
	});
});
