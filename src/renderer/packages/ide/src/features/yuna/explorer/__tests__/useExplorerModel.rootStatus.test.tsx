/**
 * useExplorerModel 根状态单测 — 加载失败与根失联同口径于模型根状态表。
 */

import { renderHook, waitFor } from '@testing-library/react';
import { useExplorerModel } from '../../../../../../agent-chat/src/explorer/useExplorerModel';

/** 构造根目录加载失败的 shell（保留 jest.Mock 供断言） */
function createFailingShell(): { invoke: jest.Mock } & NonNullable<Window['yunaShell']> {
	/** invoke 桩：fs:listDir 一律拒绝 */
	const invoke = jest.fn((channel: string) =>
		channel === 'fs:listDir' ? Promise.reject(new Error('boom')) : Promise.resolve(undefined),
	);
	return { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
}

/** 构造根目录为空的 shell（保留 jest.Mock 供断言） */
function createEmptyShell(): { invoke: jest.Mock } & NonNullable<Window['yunaShell']> {
	/** invoke 桩：根目录返回空清单 */
	const invoke = jest.fn((channel: string, rel: string) =>
		channel === 'fs:listDir' && rel === ''
			? Promise.resolve({ entries: [], truncated: false, total: 0 })
			: Promise.resolve(undefined),
	);
	return { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
}

describe('useExplorerModel 根状态', () => {
	it('加载失败的根进入 rootErrorKeys，exists=false 的根进入 missingRootKeys', async () => {
		const shell = createFailingShell();
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [
					{ rootKey: 'rk', label: 'proj', exists: true },
					{ rootKey: 'rk2', label: 'ghost', exists: false },
				],
				fsEpoch: 0,
				revealTarget: null,
			}),
		);
		await waitFor(() => {
			expect(result.current.rootErrorKeys.has('rk')).toBe(true);
		});
		expect(result.current.rootErrorKeys.has('rk2')).toBe(false);
		expect(result.current.missingRootKeys.has('rk2')).toBe(true);
		expect(result.current.missingRootKeys.has('rk')).toBe(false);
	});

	it('folderMissing 旧形态：归属根计入 missingRootKeys 且不计入加载失败', async () => {
		const shell = createEmptyShell();
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
				folderMissing: true,
				rootKey: 'rk',
			}),
		);
		await waitFor(() => {
			expect(result.current.rows.length).toBeGreaterThan(0);
		});
		expect(result.current.missingRootKeys.has('rk')).toBe(true);
		expect(result.current.rootErrorKeys.has('rk')).toBe(false);
	});
});
