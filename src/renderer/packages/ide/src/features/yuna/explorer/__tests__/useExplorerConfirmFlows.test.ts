/**
 * useExplorerConfirmFlows 测试 — 覆盖导入与根重排确认弹窗的确定性收口：
 * 收到完成回调后立即关闭弹窗并清除执行 loading，不再依赖兜底计时器。
 */

import { act, renderHook } from '@testing-library/react';
import { useExplorerConfirmFlows } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerConfirmFlows';

/** 构造 hook 参数（刷新与重排执行者桩） */
function makeParams() {
	return { refresh: jest.fn(), onReorderRoots: jest.fn() };
}

describe('useExplorerConfirmFlows 确定性收口', () => {
	it('覆盖导入成功 settled：立即关闭弹窗并清 loading', () => {
		const { result } = renderHook(() => useExplorerConfirmFlows(makeParams()));
		act(() => {
			result.current.setPendingOverwrite({ names: ['a.txt'], destLabel: 'src', resolve: jest.fn() });
		});
		act(() => {
			result.current.handleConfirmOverwrite();
		});
		expect(result.current.overwriting).toBe(true);
		expect(result.current.pendingOverwrite).not.toBeNull();
		act(() => {
			result.current.settleExternalImport({ ok: true });
		});
		expect(result.current.pendingOverwrite).toBeNull();
		expect(result.current.overwriting).toBe(false);
	});

	it('覆盖导入失败 settled：同样关闭弹窗并清 loading', () => {
		const { result } = renderHook(() => useExplorerConfirmFlows(makeParams()));
		act(() => {
			result.current.setPendingOverwrite({ names: ['a.txt'], destLabel: 'src', resolve: jest.fn() });
		});
		act(() => {
			result.current.handleConfirmOverwrite();
		});
		act(() => {
			result.current.settleExternalImport({ ok: false });
		});
		expect(result.current.pendingOverwrite).toBeNull();
		expect(result.current.overwriting).toBe(false);
		expect(result.current.overwritingRef.current).toBe(false);
	});

	it('根重排完成 settled：立即关闭弹窗并清 loading', () => {
		const { result } = renderHook(() => useExplorerConfirmFlows(makeParams()));
		act(() => {
			result.current.setPendingReorder({
				sourceRootKey: 'ref',
				targetRootKey: 'ref2',
				position: 'before',
				resolve: jest.fn(),
			});
		});
		act(() => {
			result.current.handleConfirmReorder();
		});
		expect(result.current.reordering).toBe(true);
		expect(result.current.pendingReorder).not.toBeNull();
		act(() => {
			result.current.settleRootReorder(true);
		});
		expect(result.current.pendingReorder).toBeNull();
		expect(result.current.reordering).toBe(false);
		expect(result.current.reorderingRef.current).toBe(false);
	});
});
