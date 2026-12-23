/**
 * useExplorerDirLoader 用例：失败不写空态可重试、同目录并发合并、手动刷新限流。
 */
import { act, renderHook } from '@testing-library/react';
import type { ExplorerModel } from '../../../../../../agent-chat/src/explorer/explorerModel';
import type { UseExplorerModelParams } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerModelTypes';
import { useExplorerDirLoader } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerDirLoader';

/** 构造目录加载 hook 测试环境 */
function setup(invoke: jest.Mock, loadedDirs: Array<{ rootKey: string; rel: string }> = []) {
	const loadDir = jest.fn();
	const getNode = jest.fn(() => ({ kind: 'dir', loaded: false }));
	const getLoadedDirs = jest.fn(() => loadedDirs);
	const model = {
		loadDir,
		getNode,
		getLoadedDirs,
		isLoaded: () => false,
		isTruncated: () => false,
		truncatedTotal: () => 0,
		getRoots: () => [],
		setRoots: jest.fn(),
	} as unknown as ExplorerModel;
	const onLoadFailed = jest.fn();
	const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
	const paramsRef = {
		current: {
			shell,
			roots: [{ rootKey: 'main', label: 'main', exists: true }],
			fsEpoch: 0,
			revealTarget: null,
			filesExcludePatterns: [],
			visibleRelsByRoot: {},
			markGitIgnored: true,
			sortOrder: 'default',
			onLoadFailed,
		} as UseExplorerModelParams,
	};
	const modelRef = { current: model };
	const bumpVersion = jest.fn();
	const { result, unmount } = renderHook(() =>
		useExplorerDirLoader({
			modelRef,
			paramsRef,
			bumpVersion,
			roots: [{ rootKey: 'main', exists: true }],
		}),
	);
	return { result, unmount, loadDir, onLoadFailed, getLoadedDirs, bumpVersion };
}

describe('useExplorerDirLoader', () => {
	it('目录加载失败不写空态且可重试成功，同时维护根错误标记', async () => {
		const invoke = jest
			.fn()
			.mockRejectedValueOnce(new Error('network'))
			.mockResolvedValueOnce({ entries: [] });
		const { result, loadDir } = setup(invoke);

		let firstStatus: string | undefined;
		await act(async () => {
			firstStatus = await result.current.fetchDir('main', '');
		});
		expect(firstStatus).toBe('failed');
		expect(loadDir).not.toHaveBeenCalled();
		expect(result.current.rootErrorKeys.has('main')).toBe(true);

		let secondStatus: string | undefined;
		await act(async () => {
			secondStatus = await result.current.fetchDir('main', '');
		});
		expect(secondStatus).toBe('loaded');
		expect(loadDir).toHaveBeenCalledTimes(1);
		expect(result.current.rootErrorKeys.has('main')).toBe(false);
	});

	it('同目录并发请求合并为一次 fs:listDir 调用', async () => {
		const defer: { resolve?: (value: unknown) => void } = {};
		const invoke = jest.fn(
			() =>
				new Promise<unknown>((resolve) => {
					defer.resolve = resolve;
				}),
		);
		const { result, loadDir } = setup(invoke);

		let first: Promise<string> | undefined;
		let second: Promise<string> | undefined;
		await act(async () => {
			first = result.current.fetchDir('main', 'src');
			second = result.current.fetchDir('main', 'src');
		});
		expect(invoke).toHaveBeenCalledTimes(1);

		await act(async () => {
			defer.resolve?.({ entries: [] });
			await Promise.all([first, second]);
		});
		expect(loadDir).toHaveBeenCalledTimes(1);
	});

	it('手动刷新并发不超过 4 且覆盖全部已加载目录', async () => {
		const dirs = Array.from({ length: 8 }, (_, index) => ({ rootKey: 'main', rel: `d${index}` }));
		let active = 0;
		let maxActive = 0;
		const invoke = jest.fn(async () => {
			active += 1;
			maxActive = Math.max(maxActive, active);
			await new Promise((resolve) => setTimeout(resolve, 5));
			active -= 1;
			return { entries: [] };
		});
		const { result } = setup(invoke, dirs);

		await act(async () => {
			result.current.refresh();
			await new Promise((resolve) => setTimeout(resolve, 80));
		});
		expect(invoke).toHaveBeenCalledTimes(8);
		expect(maxActive).toBeLessThanOrEqual(4);
	});
});
