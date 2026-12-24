/**
 * useExplorerModel 展开态持久化单测 — 挂载恢复、防抖写入与工作区切换隔离。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { readLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';
import { useExplorerModel } from '../../../../../../agent-chat/src/explorer/useExplorerModel';
import { TREE_STATE_LS_KEY_PREFIX, TREE_STATE_VERSION } from '../../../../../../agent-chat/src/explorer/treeStatePersistence';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(),
	writeLocal: jest.fn(),
}));

const readLocalMock = readLocal as jest.Mock;
const writeLocalMock = writeLocal as jest.Mock;

/** mock 目录条目 */
type MockEntry = { name: string; isDirectory: boolean; rel: string };

/** 构造 mock shell（invoke 按根返回目录数据） */
function createMockShell(dirsByRoot: Record<string, Record<string, MockEntry[]>>) {
	/** invoke 桩：仅处理 fs:listDir */
	const invoke = jest.fn((channel: string, rel: string, opts?: { rootKey?: string }) => {
		if (channel !== 'fs:listDir') {
			return Promise.resolve(undefined);
		}
		const data = dirsByRoot[opts?.rootKey ?? '']?.[rel];
		if (!data) {
			return Promise.reject(new Error(`no mock dir: ${opts?.rootKey ?? ''}:${rel}`));
		}
		return Promise.resolve({ entries: data, truncated: false, total: data.length });
	});
	return { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
}

/** 构造持久化载荷字符串 */
function makePayload(expanded: string[]): string {
	return JSON.stringify({ version: TREE_STATE_VERSION, expanded, updatedAt: 1 });
}

beforeEach(() => {
	readLocalMock.mockReset();
	writeLocalMock.mockReset();
});

describe('useExplorerModel 展开态持久化', () => {
	it('挂载时从 persistKey 对应存储恢复展开集合', async () => {
		readLocalMock.mockImplementation((key: string) =>
			key === `${TREE_STATE_LS_KEY_PREFIX}d:/work/a` ? makePayload(['rk:src']) : undefined,
		);
		const shell = createMockShell({ rk: { '': [{ name: 'src', isDirectory: true, rel: 'src' }], src: [] } });
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
				persistKey: 'D:/work/a',
			}),
		);
		// 恢复集合在首帧即生效，根默认展开由根清单 effect 合并
		expect(result.current.expanded.has('rk:src')).toBe(true);
		await waitFor(() => {
			expect(result.current.expanded.has('rk:')).toBe(true);
		});
	});

	it('展开目录后防抖写入当前工作区存储键', async () => {
		const shell = createMockShell({
			rk: {
				'': [{ name: 'src', isDirectory: true, rel: 'src' }],
				src: [{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' }],
			},
		});
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
				persistKey: 'D:/work/a',
			}),
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src');
		});
		await act(async () => {
			result.current.toggleDir('rk', 'src');
		});
		await waitFor(
			() => {
				expect(writeLocalMock).toHaveBeenCalledWith(
					`${TREE_STATE_LS_KEY_PREFIX}d:/work/a`,
					expect.stringContaining('rk:src'),
				);
			},
			{ timeout: 2000 },
		);
	});

	it('persistKey 变化时重读对应集合，不串工作区', async () => {
		readLocalMock.mockImplementation((key: string) => {
			if (key === `${TREE_STATE_LS_KEY_PREFIX}d:/work/a`) {
				return makePayload(['rk:', 'rk:old']);
			}
			if (key === `${TREE_STATE_LS_KEY_PREFIX}d:/work/b`) {
				return makePayload(['rk:', 'rk:new']);
			}
			return undefined;
		});
		const shell = createMockShell({ rk: { '': [] } });
		/** 稳定根清单（避免切换时触发根清单变化） */
		const roots = [{ rootKey: 'rk', label: 'proj', exists: true }];
		const { result, rerender } = renderHook(
			({ persistKey }: { persistKey: string }) =>
				useExplorerModel({ shell, roots, fsEpoch: 0, revealTarget: null, persistKey }),
			{ initialProps: { persistKey: 'D:/work/a' } },
		);
		await waitFor(() => {
			expect(result.current.expanded.has('rk:old')).toBe(true);
		});
		rerender({ persistKey: 'D:/work/b' });
		await waitFor(() => {
			expect(result.current.expanded.has('rk:new')).toBe(true);
		});
		expect(result.current.expanded.has('rk:old')).toBe(false);
	});

	it('恢复的展开目录挂载后补加载子项（先父后子）', async () => {
		readLocalMock.mockImplementation((key: string) =>
			key === `${TREE_STATE_LS_KEY_PREFIX}d:/work/a` ? makePayload(['rk:', 'rk:src']) : undefined,
		);
		const shell = createMockShell({
			rk: {
				'': [{ name: 'src', isDirectory: true, rel: 'src' }],
				src: [{ name: 'a.ts', isDirectory: false, rel: 'src/a.ts' }],
			},
		});
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
				persistKey: 'D:/work/a',
			}),
		);
		await waitFor(() => {
			expect(result.current.rows.map((r) => r.key)).toContain('rk:src/a.ts');
		});
		// 恢复的目录保持展开，且确实发起了子目录加载
		expect(result.current.expanded.has('rk:src')).toBe(true);
		expect(shell.invoke).toHaveBeenCalledWith('fs:listDir', 'src', expect.anything());
	});

	it('恢复键对应目录已不存在时清理该展开键', async () => {
		readLocalMock.mockImplementation((key: string) =>
			key === `${TREE_STATE_LS_KEY_PREFIX}d:/work/a` ? makePayload(['rk:', 'rk:gone']) : undefined,
		);
		/** invoke 桩：根目录含 gone，gone 目录返回协议失败 */
		const invoke = jest.fn((channel: string, rel: string) => {
			if (channel !== 'fs:listDir') {
				return Promise.resolve(undefined);
			}
			if (rel === '') {
				return Promise.resolve({
					entries: [{ name: 'gone', isDirectory: true, rel: 'gone' }],
					truncated: false,
					total: 1,
				});
			}
			return Promise.resolve({ ok: false, error: 'readdir-failed' });
		});
		const shell = { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
				persistKey: 'D:/work/a',
			}),
		);
		await waitFor(() => {
			expect(result.current.expanded.has('rk:gone')).toBe(false);
		});
		// 根展开键不受影响
		expect(result.current.expanded.has('rk:')).toBe(true);
	});

	it('工作区切换取消未完成的恢复加载（不再向更深层发起请求）', async () => {
		/** 手工控制 a/b 加载完成时机 */
		let releaseB: (value: unknown) => void = () => undefined;
		const bPending = new Promise<unknown>((resolve) => {
			releaseB = resolve;
		});
		/** invoke 桩：a/b 挂起，其余按层级返回 */
		const invoke = jest.fn((channel: string, rel: string) => {
			if (channel !== 'fs:listDir') {
				return Promise.resolve(undefined);
			}
			if (rel === '') {
				return Promise.resolve({
					entries: [{ name: 'a', isDirectory: true, rel: 'a' }],
					truncated: false,
					total: 1,
				});
			}
			if (rel === 'a') {
				return Promise.resolve({
					entries: [{ name: 'b', isDirectory: true, rel: 'a/b' }],
					truncated: false,
					total: 1,
				});
			}
			if (rel === 'a/b') {
				return bPending;
			}
			return Promise.resolve({ entries: [], truncated: false, total: 0 });
		});
		readLocalMock.mockImplementation((key: string) => {
			if (key === `${TREE_STATE_LS_KEY_PREFIX}d:/work/a`) {
				return makePayload(['rk:', 'rk:a', 'rk:a/b', 'rk:a/b/c']);
			}
			return undefined;
		});
		const shell = { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
		/** 稳定根清单 */
		const roots = [{ rootKey: 'rk', label: 'proj', exists: true }];
		const { rerender } = renderHook(
			({ persistKey }: { persistKey: string }) =>
				useExplorerModel({ shell, roots, fsEpoch: 0, revealTarget: null, persistKey }),
			{ initialProps: { persistKey: 'D:/work/a' } },
		);
		await waitFor(() => {
			expect(invoke.mock.calls.some((call) => call[1] === 'a/b')).toBe(true);
		});
		rerender({ persistKey: 'D:/work/b' });
		await act(async () => {
			releaseB({ entries: [{ name: 'c', isDirectory: true, rel: 'a/b/c' }], truncated: false, total: 1 });
		});
		await act(async () => {});
		// 旧轮次已取消：更深层的 a/b/c 不再发起加载
		expect(invoke.mock.calls.some((call) => call[1] === 'a/b/c')).toBe(false);
	});

	it('无 persistKey 且根键非路径形态时不读写持久化', async () => {
		const shell = createMockShell({ rk: { '': [] } });
		const { result } = renderHook(() =>
			useExplorerModel({
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
			}),
		);
		await act(async () => {
			result.current.toggleDir('rk', '');
		});
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(readLocalMock).not.toHaveBeenCalled();
		expect(writeLocalMock).not.toHaveBeenCalled();
	});
});
