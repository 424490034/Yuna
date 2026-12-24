/**
 * useExplorerRootsSync 用例：fsEpoch 变化限流重拉已加载目录，新代次取消旧轮继续领取。
 */
import { act, renderHook } from '@testing-library/react';
import type { ExplorerModel } from '../../../../../../agent-chat/src/explorer/explorerModel';
import type { UseExplorerModelParams } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerModelTypes';
import { useExplorerRootsSync } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerRootsSync';

describe('useExplorerRootsSync fsEpoch 限流', () => {
	it('fsEpoch 变化并发不超过 4，新 epoch 到来后旧轮停止继续领取', async () => {
		const loadedDirs = Array.from({ length: 10 }, (_, index) => ({
			rootKey: 'main',
			rel: `d${index}`,
		}));
		const resolvers: Array<(status: 'loaded') => void> = [];
		const fetchDir = jest.fn(
			() =>
				new Promise<'loaded'>((resolve) => {
					resolvers.push(resolve);
				}),
		);
		const model = {
			getNode: jest.fn(() => ({ kind: 'dir', loaded: true })),
			getLoadedDirs: jest.fn(() => loadedDirs),
			setRoots: jest.fn(),
			loadDir: jest.fn(),
		} as unknown as ExplorerModel;
		const modelRef = { current: model };
		const paramsRef = {
			current: {
				roots: [{ rootKey: 'main', label: 'main', exists: true }],
			} as UseExplorerModelParams,
		};
		const applyExpanded = jest.fn();
		const bumpVersion = jest.fn();
		const bumpRestoreEpoch = jest.fn();

		const { rerender, unmount } = renderHook(
			({ fsEpoch }: { fsEpoch: number }) =>
				useExplorerRootsSync({
					modelRef,
					paramsRef,
					rootsSig: 'sig',
					fsEpoch,
					bumpVersion,
					applyExpanded,
					bumpRestoreEpoch,
					fetchDir,
				}),
			{ initialProps: { fsEpoch: 0 } },
		);
		expect(fetchDir).toHaveBeenCalledTimes(0);

		rerender({ fsEpoch: 1 });
		expect(fetchDir).toHaveBeenCalledTimes(4);

		rerender({ fsEpoch: 2 });
		expect(fetchDir).toHaveBeenCalledTimes(8);

		await act(async () => {
			for (const resolve of resolvers.slice(0, 4)) {
				resolve('loaded');
			}
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(fetchDir).toHaveBeenCalledTimes(8);
		unmount();
	});
});
