/**
 * useExplorerDirLoader fetchDir 失败自愈单测 — 传输失败指数退避补试：
 * 首败即时上报 + 后台 1s/2s 补试两轮；恢复成功自动清根错误标记；
 * 穷尽保持 failed（可再经 fsEpoch/手动刷新重拉）；not-found 终局不重试。
 *
 * 注：全程 fake timers，断言不使用 waitFor（其内部 interval 同走假时钟会挂死）。
 */

import { act, renderHook } from '@testing-library/react';
import { useExplorerDirLoader } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerDirLoader';
import { createExplorerModel } from '../../../../../../agent-chat/src/explorer/explorerModel';

/** 构造可编程 invoke 桩：按调用序号返回脚本化结果（越界复用末项） */
function createScriptedShell(script: Array<() => unknown>) {
	/** 已消耗脚本条数 */
	let cursor = 0;
	/** invoke 桩（fs:listDir 逐参展开形式） */
	const invoke = jest.fn(() => {
		const step = script[Math.min(cursor, script.length - 1)];
		cursor += 1;
		return step ? Promise.resolve(step()) : Promise.reject(new Error('transport-down'));
	});
	return { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
}

/** 挂载 hook 的最小参数（单根 + 根目录拉取路径；paramsRef 与 hook 参数同形） */
function makeParams(shell: NonNullable<Window['yunaShell']>) {
	const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
	return {
		modelRef: { current: model },
		paramsRef: {
			current: {
				shell,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
			},
		},
		bumpVersion: () => undefined,
		roots: [{ rootKey: 'rk', exists: true }],
		rootKey: 'rk',
	};
}

describe('fetchDir 传输失败退避自愈', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});
	afterEach(() => {
		jest.useRealTimers();
	});

	it('首败上报 failed 后补试成功：返回 loaded 且根错误标记自动清除', async () => {
		const shell = createScriptedShell([
			() => {
				throw new Error('transport-down');
			},
			() => ({ entries: [{ name: 'src', isDirectory: true, rel: 'src' }], truncated: false, total: 1 }),
		]);
		const { result } = renderHook(() => useExplorerDirLoader(makeParams(shell)));
		// info task 含完整退避循环：先推进定时器驱动补试，再等待终态
		let task!: Promise<'loaded' | 'not-found' | 'failed' | 'skipped'>;
		await act(async () => {
			task = result.current.fetchDir('rk', '');
			await Promise.resolve();
		});
		await act(async () => {
			await jest.advanceTimersByTimeAsync(1100);
		});
		expect(await task).toBe('loaded');
		expect(shell.invoke).toHaveBeenCalledTimes(2);
		expect(result.current.rootErrorKeys.has('rk')).toBe(false);
	}, 15000);

	it('穷尽补试仍失败：保持 failed 与根错误标记，退避定时器不再续期', async () => {
		const shell = createScriptedShell([
			() => {
				throw new Error('transport-down');
			},
		]);
		const { result } = renderHook(() => useExplorerDirLoader(makeParams(shell)));
		const task = result.current.fetchDir('rk', '');
		// info 推进全部退避窗口（1s + 2s）后穷尽
		await act(async () => {
			await jest.advanceTimersByTimeAsync(3300);
		});
		expect(await task).toBe('failed');
		expect(result.current.rootErrorKeys.has('rk')).toBe(true);
		// info 首败 + 两轮补试 = 3 次调用，此后不再有定时器续期
		expect(shell.invoke).toHaveBeenCalledTimes(3);
		await act(async () => {
			await jest.advanceTimersByTimeAsync(10000);
		});
		expect(shell.invoke).toHaveBeenCalledTimes(3);
	}, 15000);

	it('not-found 终局不上报重试：单次调用即返回 not-found', async () => {
		const shell = createScriptedShell([() => ({ ok: false, error: 'readdir-failed' })]);
		const { result } = renderHook(() => useExplorerDirLoader(makeParams(shell)));
		const task = result.current.fetchDir('rk', '');
		expect(await task).toBe('not-found');
		expect(shell.invoke).toHaveBeenCalledTimes(1);
	}, 15000);
});
