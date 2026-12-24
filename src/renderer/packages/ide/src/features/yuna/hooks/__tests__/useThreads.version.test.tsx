/** useThreads 版本增量：同版本不重建、变化行增量合并、切工作区/重连全量校准 */
jest.mock('../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));

import { act, renderHook } from '@testing-library/react';
import { useThreads } from '../../../../../../agent-chat/src/hooks/useThreads';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';

/** 构造轻量线程行 */
function row(id: string, updatedAt: number, extra: Partial<ThreadInfo> = {}): ThreadInfo {
	return {
		id,
		title: id.toUpperCase(),
		updatedAt,
		previewCount: 1,
		hasUserMessages: true,
		...extra,
	};
}

/** 等待 refreshThreads 内部脱离的详情 Promise 落定 */
async function flushAsync(): Promise<void> {
	await act(async () => {
		for (let i = 0; i < 6; i++) {
			await Promise.resolve();
		}
	});
}

/** 平台桩转 yunaShell */
function asShell(shell: {
	invoke: jest.Mock;
	subscribeChat: () => () => void;
}): NonNullable<Window['yunaShell']> {
	return shell as unknown as NonNullable<Window['yunaShell']>;
}

describe('useThreads 线程列表版本增量', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		Object.defineProperty(window, 'requestIdleCallback', { value: undefined, configurable: true });
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('同版本刷新不重建行且不再拉详情', async () => {
		let lightCalls = 0;
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'threads:listLight') {
				lightCalls += 1;
				if (lightCalls === 1) {
					return {
						ok: true,
						threads: [row('t1', 1)],
						listVersion: 'lv1',
						versions: { t1: 'v1' },
					};
				}
				return {
					ok: true,
					threads: [],
					listVersion: 'lv1',
					versions: {},
					incremental: true,
					order: ['t1'],
					removedIds: [],
				};
			}
			if (channel === 'threads:listDetails') {
				return {
					ok: true,
					threads: [row('t1', 1, { subtitleFallback: '已回填详情' })],
					versions: { t1: 'v1' },
				};
			}
			return { ok: true };
		});
		const shell = { invoke, subscribeChat: () => () => undefined };
		const { result } = renderHook(() => useThreads(asShell(shell)));

		await act(async () => {
			await result.current.refreshThreads();
		});
		await flushAsync();
		const applied = result.current.threads;
		expect(applied[0]?.subtitleFallback).toBe('已回填详情');

		await act(async () => {
			await result.current.refreshThreads();
		});
		await flushAsync();

		expect(result.current.threads).toBe(applied);
		expect(invoke.mock.calls.filter(([channel]) => channel === 'threads:listDetails')).toHaveLength(1);
		const secondLight = invoke.mock.calls.filter(([channel]) => channel === 'threads:listLight')[1];
		expect(secondLight).toEqual(['threads:listLight', [{ id: 't1', version: 'v1' }]]);
	});

	it('版本变化只合并变化行并换回新详情', async () => {
		let lightCalls = 0;
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'threads:listLight') {
				lightCalls += 1;
				if (lightCalls === 1) {
					return {
						ok: true,
						threads: [row('t1', 1), row('t2', 2)],
						listVersion: 'lv1',
						versions: { t1: 'v1', t2: 'v1' },
					};
				}
				return {
					ok: true,
					threads: [row('t1', 3, { previewCount: 2 })],
					listVersion: 'lv2',
					versions: { t1: 'v2' },
					incremental: true,
					order: ['t1', 't2'],
					removedIds: [],
				};
			}
			if (channel === 'threads:listDetails') {
				return {
					ok: true,
					threads: [
						row('t1', lightCalls > 1 ? 3 : 1, {
							previewCount: lightCalls > 1 ? 2 : 1,
							subtitleFallback: lightCalls > 1 ? '新详情' : '旧详情',
						}),
						row('t2', 2, { subtitleFallback: '旧详情' }),
					],
					versions: { t1: lightCalls > 1 ? 'v2' : 'v1', t2: 'v1' },
				};
			}
			return { ok: true };
		});
		const shell = { invoke, subscribeChat: () => () => undefined };
		const { result } = renderHook(() => useThreads(asShell(shell)));

		await act(async () => {
			await result.current.refreshThreads();
		});
		await flushAsync();
		const previousT2 = result.current.threads[1];
		expect(previousT2?.subtitleFallback).toBe('旧详情');

		await act(async () => {
			await result.current.refreshThreads();
		});
		await flushAsync();

		expect(result.current.threads.map((item) => item.id)).toEqual(['t1', 't2']);
		expect(result.current.threads[0]?.previewCount).toBe(2);
		expect(result.current.threads[0]?.subtitleFallback).toBe('新详情');
		expect(result.current.threads[1]).toBe(previousT2);

		const secondLight = invoke.mock.calls.filter(([channel]) => channel === 'threads:listLight')[1];
		expect(secondLight).toEqual([
			'threads:listLight',
			[
				{ id: 't1', version: 'v1' },
				{ id: 't2', version: 'v1' },
			],
		]);
		const secondDetail = invoke.mock.calls.filter(([channel]) => channel === 'threads:listDetails')[1];
		expect(secondDetail).toEqual([
			'threads:listDetails',
			[
				{ id: 't1', version: 'v1' },
				{ id: 't2', version: 'v1' },
			],
		]);
	});

	it('重置后刷新走全量校准（列表不带版本，详情全量重算）', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'threads:listLight') {
				return {
					ok: true,
					threads: [row('t1', 1)],
					listVersion: 'lv1',
					versions: { t1: 'v1' },
				};
			}
			if (channel === 'threads:listDetails') {
				return { ok: true, threads: [row('t1', 1)], versions: { t1: 'v1' } };
			}
			return { ok: true };
		});
		const shell = { invoke, subscribeChat: () => () => undefined };
		const { result } = renderHook(() => useThreads(asShell(shell)));

		await act(async () => {
			await result.current.refreshThreads();
		});
		await flushAsync();

		act(() => {
			result.current.resetThreadState();
		});

		await act(async () => {
			await result.current.refreshThreads();
		});
		await flushAsync();

		const lightCall = invoke.mock.calls.filter(([channel]) => channel === 'threads:listLight')[1];
		expect(lightCall).toEqual(['threads:listLight']);
		const detailCall = invoke.mock.calls.filter(([channel]) => channel === 'threads:listDetails')[1];
		expect(detailCall).toEqual(['threads:listDetails', [{ id: 't1', version: '' }]]);
	});

	it('列表拉取失败后下次刷新恢复全量校准', async () => {
		let failFirst = true;
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'threads:listLight') {
				if (failFirst) {
					failFirst = false;
					throw new Error('econnreset');
				}
				return {
					ok: true,
					threads: [row('t1', 1)],
					listVersion: 'lv1',
					versions: { t1: 'v1' },
				};
			}
			if (channel === 'threads:listDetails') {
				return { ok: true, threads: [row('t1', 1)], versions: { t1: 'v1' } };
			}
			return { ok: true };
		});
		const shell = { invoke, subscribeChat: () => () => undefined };
		const { result } = renderHook(() => useThreads(asShell(shell)));

		await act(async () => {
			await expect(result.current.refreshThreads()).rejects.toThrow('econnreset');
		});

		await act(async () => {
			await result.current.refreshThreads();
		});
		await flushAsync();

		const lightCalls = invoke.mock.calls.filter(([channel]) => channel === 'threads:listLight');
		expect(lightCalls[1]).toEqual(['threads:listLight']);
		expect(result.current.threads.map((item) => item.id)).toEqual(['t1']);
	});
});
