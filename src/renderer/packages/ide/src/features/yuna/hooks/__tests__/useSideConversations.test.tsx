/**
 * useSideConversations 状态测试
 * 覆盖：openSide 增 tab 并落库、上限 5、closeSide 移除回切、主会话切换跟随与 activeId 恢复、
 * 无绑定空态、快捷键触发 onToggleFocus
 */

import { act, renderHook } from '@testing-library/react';

jest.mock('../../../../../../agent-chat/src/apis/sideConversationApi', () => ({
	createSideConversation: jest.fn(),
}));

import { createSideConversation } from '../../../../../../agent-chat/src/apis/sideConversationApi';
import { useSideConversations } from '../../../../../../agent-chat/src/hooks/useSideConversations';
import { loadSideTabs, saveSideTabs } from '../../../../../../agent-chat/src/utils/sideConversationStorage';
import { resetLocalStoreForTests } from '../../../../../../agent-chat/src/utils/localStore';
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';

const mockedCreate = createSideConversation as jest.Mock;

/** 构造创建成功返回的主线程信息 */
const threadInfo = (id: string, title: string): ThreadInfo =>
	({ id, title, updatedAt: Date.now() }) as ThreadInfo;

beforeEach(() => {
	resetLocalStoreForTests();
	mockedCreate.mockReset();
});

describe('useSideConversations', () => {
	it('openSide 创建线程并增加 tab 且落库，active 指向新 tab', async () => {
		mockedCreate.mockResolvedValue(threadInfo('s1', '侧边一'));
		const { result } = renderHook(() => useSideConversations('p1'));

		let ok = false;
		await act(async () => {
			ok = await result.current.openSide({ initialContext: { selectedText: '文本' } });
		});
		expect(ok).toBe(true);
		expect(mockedCreate).toHaveBeenCalledWith(
			expect.objectContaining({ parentThreadId: 'p1', initialContext: { selectedText: '文本' } }),
		);
		expect(result.current.tabs).toHaveLength(1);
		expect(result.current.tabs[0].threadId).toBe('s1');
		expect(result.current.activeId).toBe('s1');
		// info 落库校验
		expect(loadSideTabs().tabsByParent['p1']).toHaveLength(1);
	});

	it('单个主会话最多 5 个 tab，超出返回 false', async () => {
		for (let i = 1; i <= 5; i += 1) {
			mockedCreate.mockResolvedValue(threadInfo(`s${i}`, `侧边${i}`));
			const { result } = renderHook(() => useSideConversations('p1'));
			let ok = false;
			await act(async () => {
				ok = await result.current.openSide({});
			});
			expect(ok).toBe(true);
		}
		// info 上限拒绝：第 6 个返回 false 且不调用创建
		mockedCreate.mockReset();
		mockedCreate.mockResolvedValue(threadInfo('s6', '侧边6'));
		const { result } = renderHook(() => useSideConversations('p1'));
		let ok = true;
		await act(async () => {
			ok = await result.current.openSide({});
		});
		expect(ok).toBe(false);
		expect(mockedCreate).not.toHaveBeenCalled();
		expect(result.current.canOpenMore).toBe(false);
	});

	it('closeSide 移除 tab 并回切到相邻 tab', async () => {
		mockedCreate.mockResolvedValue(threadInfo('s1', '侧边一'));
		const first = renderHook(() => useSideConversations('p1'));
		await act(async () => {
			await first.result.current.openSide({});
		});
		mockedCreate.mockResolvedValue(threadInfo('s2', '侧边二'));
		const second = renderHook(() => useSideConversations('p1'));
		await act(async () => {
			await second.result.current.openSide({});
		});
		expect(second.result.current.activeId).toBe('s2');

		act(() => {
			second.result.current.closeSide('s2');
		});
		expect(second.result.current.tabs.map((t) => t.threadId)).toEqual(['s1']);
		expect(second.result.current.activeId).toBe('s1');

		// info 关闭唯一 tab 后回到空态
		act(() => {
			second.result.current.closeSide('s1');
		});
		expect(second.result.current.tabs).toHaveLength(0);
		expect(second.result.current.activeId).toBeNull();
	});

	it('切换主会话时 tabs 跟随，切回后恢复上次 activeId', async () => {
		// info 预置 p1 两个 tab，active 为 s2
		saveSideTabs({
			tabsByParent: {
				p1: [
					{ threadId: 's1', title: '侧边一', createdAt: 1 },
					{ threadId: 's2', title: '侧边二', createdAt: 2 },
				],
			},
			activeByParent: { p1: 's2' },
		});
		const { result, rerender } = renderHook(({ parent }) => useSideConversations(parent), {
			initialProps: { parent: 'p1' },
		});
		expect(result.current.tabs.map((t) => t.threadId)).toEqual(['s1', 's2']);
		expect(result.current.activeId).toBe('s2');

		// info 切到无绑定主会话：空态
		rerender({ parent: 'p2' });
		expect(result.current.tabs).toEqual([]);
		expect(result.current.activeId).toBeNull();

		// info 切回 p1：恢复上次 active
		rerender({ parent: 'p1' });
		expect(result.current.tabs.map((t) => t.threadId)).toEqual(['s1', 's2']);
		expect(result.current.activeId).toBe('s2');
	});

	it('setActive 切换 tab 并落库', async () => {
		saveSideTabs({
			tabsByParent: {
				p1: [
					{ threadId: 's1', title: '侧边一', createdAt: 1 },
					{ threadId: 's2', title: '侧边二', createdAt: 2 },
				],
			},
			activeByParent: { p1: 's1' },
		});
		const { result } = renderHook(() => useSideConversations('p1'));
		act(() => {
			result.current.setActive('s2');
		});
		expect(result.current.activeId).toBe('s2');
		expect(loadSideTabs().activeByParent['p1']).toBe('s2');
	});

	it('快捷键 Ctrl/Cmd+Shift+Alt+S 触发 onToggleFocus', () => {
		const onToggleFocus = jest.fn();
		renderHook(() => useSideConversations('p1', { onToggleFocus }));
		const event = new KeyboardEvent('keydown', {
			key: 's',
			ctrlKey: true,
			shiftKey: true,
			altKey: true,
			cancelable: true,
		});
		window.dispatchEvent(event);
		expect(onToggleFocus).toHaveBeenCalledTimes(1);
		expect(event.defaultPrevented).toBe(true);
	});

	it('createSideConversation 失败时 openSide 返回 false 且不落库', async () => {
		mockedCreate.mockRejectedValue(new Error('parent-thread-not-found'));
		const { result } = renderHook(() => useSideConversations('p1'));
		let ok = true;
		await act(async () => {
			ok = await result.current.openSide({});
		});
		expect(ok).toBe(false);
		expect(loadSideTabs().tabsByParent['p1']).toBeUndefined();
	});
});
