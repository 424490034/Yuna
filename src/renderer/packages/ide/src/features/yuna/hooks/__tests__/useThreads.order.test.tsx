/**
 * useThreads.order.test — 线程列表稳定排序延迟提交与侧栏行顺序收敛。
 */
jest.mock('../../../../../../agent-chat/src/components/panel/devEnv', () => ({ isDevEnv: false }));
jest.mock('../../../../../../agent-chat/src/utils/debugLog', () => ({ debugLog: () => undefined }));

import { act, renderHook } from '@testing-library/react';
import { useThreads } from '../../../../../../agent-chat/src/hooks/useThreads';
import { normWorkspaceRootKey } from '../../../../../../agent-chat/src/utils/workspaceRootKey';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';

/** 构造线程行 */
function row(id: string, updatedAt: number, extra: Partial<ThreadInfo> = {}): ThreadInfo {
	return {
		id,
		title: id.toUpperCase(),
		updatedAt,
		previewCount: 0,
		hasUserMessages: true,
		...extra,
	};
}

/** 构造最小 shell 替身 */
function createShell(threads: ThreadInfo[]) {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'threads:listLight' || channel === 'threads:listDetails') {
			return { ok: true, threads };
		}
		if (channel === 'threads:listAgentSidebar') {
			return {
				workspaces: [{ requestedPath: 'D:/ws', resolvedPath: 'D:/ws', threads }],
			};
		}
		return { ok: true };
	});
	return { invoke, subscribeChat: () => () => undefined };
}

/** 壳类型断言 */
function asShell(shell: ReturnType<typeof createShell>) {
	return shell as unknown as NonNullable<Window['yunaShell']>;
}

describe('useThreads 线程排序', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		// 强制空闲调度走定时器兜底，便于用假时钟推进
		Object.defineProperty(window, 'requestIdleCallback', { value: undefined, configurable: true });
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('刷新后延迟到空闲期提交稳定排序（置顶优先）', async () => {
		const shell = createShell([
			row('a', 300),
			row('c', 200),
			row('d', 200),
			row('b', 100, { pinned: true }),
		]);
		const { result } = renderHook(() => useThreads(asShell(shell)));

		await act(async () => {
			await result.current.refreshThreads();
		});
		// 空闲任务尚未执行：保持服务端返回顺序，不打断当前交互
		expect(result.current.threads.map((item) => item.id)).toEqual(['a', 'c', 'd', 'b']);

		act(() => {
			jest.advanceTimersByTime(400);
		});
		// 空闲期提交：置顶 b 在前，其余按更新时间倒序，同时刻按标题稳定
		expect(result.current.threads.map((item) => item.id)).toEqual(['b', 'a', 'c', 'd']);
	});

	it('侧栏各工作区线程行按稳定全序落库', async () => {
		const shell = createShell([row('y', 100), row('x', 300), row('z', 200, { pinned: true })]);
		const { result } = renderHook(() => useThreads(asShell(shell)));

		await act(async () => {
			await result.current.refreshAgentSidebarThreads(['D:/ws']);
		});

		const key = normWorkspaceRootKey('D:/ws');
		expect(result.current.sidebarThreadsByPathKey[key]?.map((item) => item.id)).toEqual([
			'z',
			'x',
			'y',
		]);
	});
});
