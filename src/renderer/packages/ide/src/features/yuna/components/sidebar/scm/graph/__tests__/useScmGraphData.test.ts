/**
 * useScmGraphData 测试：首页拉取、可见性、引用过滤、续页、迟到响应、上游合并与提交详情。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useScmGraphData } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/useScmGraphData';
import type { GraphCommit } from '../../../../../../../../../agent-chat/src/types/scmGraph';
import type { UseScmGraphDataOptions } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';

/** 提交桩 */
function makeCommit(hash: string, overrides: Partial<GraphCommit> = {}): GraphCommit {
	return {
		hash,
		parents: [],
		author: 'tester',
		date: 0,
		subject: `commit ${hash}`,
		body: '',
		refs: [],
		isHead: false,
		...overrides,
	};
}

/** 统计指定通道调用 */
function callsOf(invoke: jest.Mock, channel: string): unknown[][] {
	return invoke.mock.calls.filter((call) => call[0] === channel);
}

/** 真实定时器下等待指定毫秒 */
function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 构造 hook 入参 */
function makeProps(shell: { invoke: jest.Mock }, overrides: Partial<UseScmGraphDataOptions> = {}): UseScmGraphDataOptions {
	return { shell, rootKey: 'main', ...overrides };
}

describe('useScmGraphData 首页与过滤', () => {
	it('首页按 20 条拉取当前 HEAD 历史并读取上游差异', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:logGraph') {
				return { ok: true, commits: [makeCommit('a')] };
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		const { result } = renderHook(() => useScmGraphData(makeProps(shell)));

		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(1));
		expect(invoke).toHaveBeenCalledWith('git:logGraph', 20, 0, '', 'main');
		expect(invoke).toHaveBeenCalledWith('git:logRange', 50, 'main');
		expect(result.current.viewModel.loading).toBe(false);
	});

	it('active=false 时不发起请求', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [] }));
		const shell = { invoke };
		renderHook(() => useScmGraphData(makeProps(shell, { active: false })));

		await act(async () => {
			await Promise.resolve();
		});
		expect(invoke).not.toHaveBeenCalled();
	});

	it('refFilter 变化重拉首页且不再读取上游差异', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:logGraph') {
				return { ok: true, commits: [makeCommit('a')] };
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		const { result, rerender } = renderHook((props: UseScmGraphDataOptions) => useScmGraphData(props), {
			initialProps: makeProps(shell),
		});
		await waitFor(() => expect(callsOf(invoke, 'git:logGraph')).toHaveLength(1));

		rerender(makeProps(shell, { refFilter: 'dev' }));
		await waitFor(() => expect(callsOf(invoke, 'git:logGraph')).toHaveLength(2));
		expect(callsOf(invoke, 'git:logGraph')[1]).toEqual(['git:logGraph', 20, 0, 'dev', 'main']);
		expect(callsOf(invoke, 'git:logRange')).toHaveLength(1);
		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(1));
		expect(result.current.viewModel.items[0]?.incoming).toBe(false);
		expect(result.current.viewModel.items[0]?.outgoing).toBe(false);
	});
});

describe('useScmGraphData 续页', () => {
	it('loadMore 以 skip=20 拉取下一页并追加', async () => {
		const invoke = jest.fn(async (channel: string, _count: number, skip: number) => {
			if (channel === 'git:logGraph') {
				return {
					ok: true,
					commits:
						skip === 0
							? Array.from({ length: 20 }, (_, index) => makeCommit(`page1-${index}`))
							: [makeCommit('page2-0')],
				};
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		const { result } = renderHook(() => useScmGraphData(makeProps(shell)));
		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(20));

		await act(async () => {
			await result.current.loadMore();
		});

		expect(callsOf(invoke, 'git:logGraph')[1]).toEqual(['git:logGraph', 20, 20, '', 'main']);
		expect(result.current.viewModel.items).toHaveLength(21);
		expect(result.current.viewModel.hasMore).toBe(false);
	});

	it('重置期间迟到的续页响应被丢弃并补拉首页', async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const invoke = jest.fn(async (channel: string, _count: number, skip: number) => {
			if (channel === 'git:logGraph') {
				if (skip === 0) {
					return { ok: true, commits: Array.from({ length: 20 }, (_, index) => makeCommit(`first-${index}`)) };
				}
				await gate;
				return { ok: true, commits: [makeCommit('late')] };
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		const { result, rerender } = renderHook((props: UseScmGraphDataOptions) => useScmGraphData(props), {
			initialProps: makeProps(shell),
		});
		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(20));

		let more: Promise<void> = Promise.resolve();
		act(() => {
			more = result.current.loadMore();
		});
		await waitFor(() => expect(callsOf(invoke, 'git:logGraph')).toHaveLength(2));

		rerender(makeProps(shell, { active: false }));
		rerender(makeProps(shell, { active: true }));
		expect(callsOf(invoke, 'git:logGraph')).toHaveLength(2);

		release();
		await act(async () => {
			await more;
		});
		await waitFor(() => expect(callsOf(invoke, 'git:logGraph')).toHaveLength(3));
		expect(callsOf(invoke, 'git:logGraph')[2]).toEqual(['git:logGraph', 20, 0, '', 'main']);
		expect(result.current.viewModel.items.some((item) => item.commit.hash === 'late')).toBe(false);
		expect(result.current.viewModel.items).toHaveLength(20);
	});
});

describe('useScmGraphData 上游与详情', () => {
	it('incoming 前置串链、outgoing 命中打标', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:logGraph') {
				return { ok: true, commits: [makeCommit('a'), makeCommit('b')] };
			}
			return {
				ok: true,
				incoming: [{ hash: 'in-1', subject: 'incoming', author: 'remote', date: 100 }],
				outgoing: [{ hash: 'b', subject: 'outgoing', author: 'local', date: 90 }],
			};
		});
		const shell = { invoke };
		const { result } = renderHook(() => useScmGraphData(makeProps(shell)));
		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(3));

		const [incoming, first, second] = result.current.viewModel.items;
		expect(incoming?.commit.hash).toBe('in-1');
		expect(incoming?.incoming).toBe(true);
		expect(incoming?.row.parents).toEqual([]);
		expect(first?.commit.hash).toBe('a');
		expect(first?.outgoing).toBe(false);
		expect(second?.commit.hash).toBe('b');
		expect(second?.outgoing).toBe(true);
	});

	it('展开提交文件：showCommit 且同一时刻仅展开一个', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:logGraph') {
				return { ok: true, commits: [makeCommit('a'), makeCommit('b')] };
			}
			if (channel === 'git:showCommit') {
				return { ok: true, files: [{ status: 'M', rel: 'src/a.ts' }] };
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		const { result } = renderHook(() => useScmGraphData(makeProps(shell)));
		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(2));

		await act(async () => {
			await result.current.toggleCommit('a');
		});
		expect(invoke).toHaveBeenCalledWith('git:showCommit', 'a', 'main');
		expect(result.current.expanded.hash).toBe('a');
		expect(result.current.expanded.files).toEqual([{ status: 'M', rel: 'src/a.ts' }]);

		await act(async () => {
			await result.current.toggleCommit('b');
		});
		expect(result.current.expanded.hash).toBe('b');

		await act(async () => {
			await result.current.toggleCommit('b');
		});
		expect(result.current.expanded.hash).toBeNull();
	});

	it('refresh 重置分页并重拉首页', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:logGraph') {
				return { ok: true, commits: [makeCommit('a')] };
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		const { result } = renderHook(() => useScmGraphData(makeProps(shell)));
		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(1));

		await act(async () => {
			await result.current.refresh();
		});

		expect(callsOf(invoke, 'git:logGraph')).toHaveLength(2);
		expect(callsOf(invoke, 'git:logGraph')[1]).toEqual(['git:logGraph', 20, 0, '', 'main']);
		expect(result.current.viewModel.items).toHaveLength(1);
	});
});

describe('useScmGraphData 仓库变更事件', () => {
	it('active 且根匹配时合并事件后重拉首页', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:logGraph') {
				return { ok: true, commits: [makeCommit('a')] };
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		const { result } = renderHook(() => useScmGraphData(makeProps(shell)));
		await waitFor(() => expect(callsOf(invoke, 'git:logGraph')).toHaveLength(1));

		// 连续两次事件（含缺省 rootKey）合并为一次刷新
		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed', { detail: { rootKey: 'main' } }));
			window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed'));
		});

		await waitFor(() => expect(callsOf(invoke, 'git:logGraph')).toHaveLength(2));
		expect(callsOf(invoke, 'git:logGraph')[1]).toEqual(['git:logGraph', 20, 0, '', 'main']);
		await waitFor(() => expect(result.current.viewModel.items).toHaveLength(1));
	});

	it('active=false 时忽略事件', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [] }));
		const shell = { invoke };
		renderHook(() => useScmGraphData(makeProps(shell, { active: false })));

		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed', { detail: { rootKey: 'main' } }));
		});
		await act(async () => {
			await wait(200);
		});

		expect(invoke).not.toHaveBeenCalled();
	});

	it('不同 rootKey 的事件被忽略', async () => {
		const invoke = jest.fn(async (channel: string) => {
			if (channel === 'git:logGraph') {
				return { ok: true, commits: [makeCommit('a')] };
			}
			return { ok: true, incoming: [], outgoing: [] };
		});
		const shell = { invoke };
		renderHook(() => useScmGraphData(makeProps(shell)));
		await waitFor(() => expect(callsOf(invoke, 'git:logGraph')).toHaveLength(1));

		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed', { detail: { rootKey: 'other' } }));
		});
		await act(async () => {
			await wait(200);
		});

		expect(callsOf(invoke, 'git:logGraph')).toHaveLength(1);
	});
});
