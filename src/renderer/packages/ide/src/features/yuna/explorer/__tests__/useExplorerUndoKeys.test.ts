/**
 * useExplorerUndoKeys 单测 — 撤销/重做成功后刷新树，空栈/重入/失败不刷新。
 */

import { act, renderHook } from '@testing-library/react';
import { redoExplorerAction, undoExplorerAction } from '../explorerUndoJournal';
import { useExplorerUndoKeys } from '../useExplorerUndoKeys';

jest.mock('../explorerUndoJournal', () => ({
	undoExplorerAction: jest.fn(),
	redoExplorerAction: jest.fn(),
}));

/** 撤销执行桩 */
const undoMock = undoExplorerAction as jest.MockedFunction<typeof undoExplorerAction>;
/** 重做执行桩 */
const redoMock = redoExplorerAction as jest.MockedFunction<typeof redoExplorerAction>;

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
