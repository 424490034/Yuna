/**
 * useScmTimelineData 测试：首页拉取、翻页追加、迟到响应丢弃、事件刷新与错误态。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useScmTimelineData } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/timeline/useScmTimelineData';
import type { TimelineCommit, UseScmTimelineDataOptions } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/timeline/types';

/** 构造提交桩 */
function makeCommit(hash: string): TimelineCommit {
	return { hash, author: 'tester', date: '2026-01-01T00:00:00Z', subject: `commit ${hash}` };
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
function makeProps(sh: { invoke: jest.Mock }, overrides: Partial<UseScmTimelineDataOptions> = {}): UseScmTimelineDataOptions {
	return { shell: sh, rootKey: 'main', rel: 'src/a.ts', ...overrides };
}

describe('useScmTimelineData 首页', () => {
	it('按 50 条 limit 拉取并渲染提交列表', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [makeCommit('a'), makeCommit('b')] }));
		const shell = { invoke };
		const { result } = renderHook(() => useScmTimelineData(makeProps(shell)));

		await waitFor(() => expect(result.current.commits).toHaveLength(2));
		expect(invoke).toHaveBeenCalledWith('git:fileHistory', { rel: 'src/a.ts', limit: 50 }, 'main');
		expect(result.current.loading).toBe(false);
		expect(result.current.hasMore).toBe(false);
	});

	it('rel 为空时不发起请求', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [] }));
		const shell = { invoke };
		renderHook(() => useScmTimelineData(makeProps(shell, { rel: '' })));

		await act(async () => {
			await Promise.resolve();
		});
		expect(invoke).not.toHaveBeenCalled();
	});

	it('active=false 时不发起请求', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [] }));
		const shell = { invoke };
		renderHook(() => useScmTimelineData(makeProps(shell, { active: false })));

		await act(async () => {
			await Promise.resolve();
		});
		expect(invoke).not.toHaveBeenCalled();
	});

	it('接口失败时记录错误并清空列表', async () => {
		const invoke = jest.fn(async () => ({ ok: false, error: 'boom' }));
		const shell = { invoke };
		const { result } = renderHook(() => useScmTimelineData(makeProps(shell)));

		await waitFor(() => expect(result.current.error).toBe('boom'));
		expect(result.current.commits).toHaveLength(0);
		expect(result.current.hasMore).toBe(false);
	});

	it('请求异常时回落通用错误 key', async () => {
		const invoke = jest.fn(async () => {
			throw new Error('network');
		});
		const shell = { invoke };
		const { result } = renderHook(() => useScmTimelineData(makeProps(shell)));

		await waitFor(() => expect(result.current.error).toBe('scm.errAction'));
	});
});

describe('useScmTimelineData 翻页', () => {
	it('loadMore 以累计 limit 拉取并追加截掉前缀', async () => {
		const firstPage = Array.from({ length: 50 }, (_, index) => makeCommit(`p1-${index}`));
		const secondPage = [...firstPage, makeCommit('p2-0')];
		const invoke = jest.fn(async (_channel: string, opts: { limit: number }) => ({
			ok: true,
			commits: opts.limit === 50 ? firstPage : secondPage,
		}));
		const shell = { invoke };
		const { result } = renderHook(() => useScmTimelineData(makeProps(shell)));
		await waitFor(() => expect(result.current.commits).toHaveLength(50));

		await act(async () => {
			await result.current.loadMore();
		});

		expect(callsOf(invoke, 'git:fileHistory')[1]).toEqual(['git:fileHistory', { rel: 'src/a.ts', limit: 100 }, 'main']);
		expect(result.current.commits).toHaveLength(51);
		expect(result.current.commits[50]?.hash).toBe('p2-0');
		expect(result.current.hasMore).toBe(false);
	});

	it('换文件时重置并重新拉取（迟到响应丢弃）', async () => {
		let release: () => void = () => {};
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const invoke = jest.fn(async (_channel: string, opts: { rel: string }) => {
			if (opts.rel === 'src/a.ts') {
				await gate;
				return { ok: true, commits: [makeCommit('stale-a')] };
			}
			return { ok: true, commits: [makeCommit('fresh-b')] };
		});
		const shell = { invoke };
		const { result, rerender } = renderHook((props: UseScmTimelineDataOptions) => useScmTimelineData(props), {
			initialProps: makeProps(shell),
		});

		rerender(makeProps(shell, { rel: 'src/b.ts' }));
		await waitFor(() => expect(result.current.commits[0]?.hash).toBe('fresh-b'));

		release();
		await act(async () => {
			await wait(50);
		});
		expect(result.current.commits[0]?.hash).toBe('fresh-b');
	});

	it('refresh 重置并重拉首页', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [makeCommit('a')] }));
		const shell = { invoke };
		const { result } = renderHook(() => useScmTimelineData(makeProps(shell)));
		await waitFor(() => expect(result.current.commits).toHaveLength(1));

		await act(async () => {
			await result.current.refresh();
		});

		expect(callsOf(invoke, 'git:fileHistory')).toHaveLength(2);
		expect(result.current.commits).toHaveLength(1);
	});
});

describe('useScmTimelineData 仓库变更事件', () => {
	it('active 且根匹配时合并事件后刷新', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [makeCommit('a')] }));
		const shell = { invoke };
		const { result } = renderHook(() => useScmTimelineData(makeProps(shell)));
		await waitFor(() => expect(callsOf(invoke, 'git:fileHistory')).toHaveLength(1));

		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed', { detail: { rootKey: 'main' } }));
			window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed'));
		});

		await waitFor(() => expect(callsOf(invoke, 'git:fileHistory')).toHaveLength(2));
		expect(result.current.commits).toHaveLength(1);
	});

	it('不同 rootKey 的事件被忽略', async () => {
		const invoke = jest.fn(async () => ({ ok: true, commits: [makeCommit('a')] }));
		const shell = { invoke };
		renderHook(() => useScmTimelineData(makeProps(shell)));
		await waitFor(() => expect(callsOf(invoke, 'git:fileHistory')).toHaveLength(1));

		act(() => {
			window.dispatchEvent(new CustomEvent('yuna:scm-repository-changed', { detail: { rootKey: 'other' } }));
		});
		await act(async () => {
			await wait(200);
		});

		expect(callsOf(invoke, 'git:fileHistory')).toHaveLength(1);
	});
});
