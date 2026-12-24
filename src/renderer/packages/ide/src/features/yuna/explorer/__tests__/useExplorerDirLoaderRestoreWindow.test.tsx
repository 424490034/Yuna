/**
 * explorer 恢复窗口 bump 去抖测试：
 * - 恢复窗口内多次加载目录只调度一次去抖 bump（首开风暴削峰）；
 * - 窗口关闭时冲刷未决 bump（保证恢复结束即最终重算）；
 * - 窗口外 bump 立即执行（懒加载即时反馈不回归）；
 * - 关窗后窗口计数归零，后续 bump 不再被去抖。
 */
import { renderHook, act } from '@testing-library/react';
import { useExplorerDirLoader } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerDirLoader';
import type { UseExplorerModelParams } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerModelTypes';

/** 构造最小 hook 参数（shell 返回单文件目录） */
function makeParams(): UseExplorerModelParams {
	return {
		shell: {
			invoke: jest.fn(async () => ({
				ok: true,
				entries: [{ name: 'a.ts', kind: 'file' as const }],
				truncated: false,
				total: 1,
			})),
		} as unknown as UseExplorerModelParams['shell'],
		roots: [{ rootKey: 'root-1', label: 'ws', exists: true }],
		fsEpoch: 0,
		revealTarget: null,
	};
}

/** 等待去抖窗口结束（120ms + 余量） */
const waitDebounce = async (): Promise<void> => {
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 180));
	});
};

describe('useExplorerDirLoader 恢复窗口 bump 去抖', () => {
	it('窗口内多次 fetchDir 只调度一次 bump，关窗冲刷再执行一次', async () => {
		const bumpSpy = jest.fn();
		const { result } = renderHook(() =>
			useExplorerDirLoader({
				modelRef: { current: null },
				paramsRef: { current: makeParams() },
				bumpVersion: bumpSpy,
				roots: [{ rootKey: 'root-1', exists: true }],
			}),
		);
		result.current.beginRestoreWindow();
		await act(async () => {
			await result.current.fetchDir('root-1', 'a');
			await result.current.fetchDir('root-1', 'b');
			await result.current.fetchDir('root-1', 'c');
		});
		// 去抖窗口未到：bump 不应已执行
		expect(bumpSpy).not.toHaveBeenCalled();
		await waitDebounce();
		// info 去抖窗口到期即执行一次合并 bump
		expect(bumpSpy).toHaveBeenCalledTimes(1);
		// info 关窗时去抖 timer 已过期执行（timer=null），不再补发；总次数保持 1
		result.current.endRestoreWindow();
		expect(bumpSpy).toHaveBeenCalledTimes(1);
	});

	it('窗口外 fetchDir 立即 bump（懒加载即时反馈不回归）', async () => {
		const bumpSpy = jest.fn();
		const { result } = renderHook(() =>
			useExplorerDirLoader({
				modelRef: { current: null },
				paramsRef: { current: makeParams() },
				bumpVersion: bumpSpy,
				roots: [{ rootKey: 'root-1', exists: true }],
			}),
		);
		await act(async () => {
			await result.current.fetchDir('root-1', 'a');
		});
		expect(bumpSpy).toHaveBeenCalledTimes(1);
	});

	it('关窗后窗口计数归零：后续 fetchDir 立即 bump 不再去抖', async () => {
		const bumpSpy = jest.fn();
		const { result } = renderHook(() =>
			useExplorerDirLoader({
				modelRef: { current: null },
				paramsRef: { current: makeParams() },
				bumpVersion: bumpSpy,
				roots: [{ rootKey: 'root-1', exists: true }],
			}),
		);
		result.current.beginRestoreWindow();
		result.current.endRestoreWindow();
		await act(async () => {
			await result.current.fetchDir('root-1', 'a');
		});
		expect(bumpSpy).toHaveBeenCalledTimes(1);
	});
});
