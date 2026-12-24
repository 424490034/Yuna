/**
 * useComposerUrlCompletion：键入触发拉候选、防抖、序号防竞态、上下键高亮、回车插入。
 * 隔离 api 与富文本 DOM helper（聚焦 hook 编排语义）。
 */
// info 显式工厂 mock：避免加载 composerRichDom 真实模块（其 fileTypeIcons → react-dom/server 的
// info MessageChannel 会让 jest worker 挂起）
jest.mock('../../../../../../agent-chat/src/apis/urlCompletion', () => ({
	useUrlCompletions: jest.fn(),
	useUrlCompletionSchemes: jest.fn(),
}));
jest.mock('../../../../../../agent-chat/src/utils/composerRichDom', () => ({
	textBeforeCaretForAt: jest.fn(),
	getCaretRectFromRichRoot: jest.fn(() => null),
	readSegmentsFromRoot: jest.fn(() => []),
	applyUrlCompletionInsert: jest.fn(),
}));

import { renderHook, act, waitFor } from '@testing-library/react';
import { useComposerUrlCompletion } from '../../../../../../agent-chat/src/hooks/useComposerUrlCompletion';
import { useUrlCompletions } from '../../../../../../agent-chat/src/apis/urlCompletion';
import {
	applyUrlCompletionInsert,
	getCaretRectFromRichRoot,
	readSegmentsFromRoot,
	textBeforeCaretForAt,
} from '../../../../../../agent-chat/src/utils/composerRichDom';

const mockUseUrlCompletions = useUrlCompletions as jest.Mock;
const mockTextBefore = textBeforeCaretForAt as jest.Mock;
const mockGetCaret = getCaretRectFromRichRoot as jest.Mock;
const mockReadSegments = readSegmentsFromRoot as jest.Mock;
const mockInsert = applyUrlCompletionInsert as jest.Mock;

/** 键盘事件桩 */
function keyEvent(key: string): React.KeyboardEvent {
	return { key, shiftKey: false, preventDefault: jest.fn(), stopPropagation: jest.fn() } as unknown as React.KeyboardEvent;
}

describe('useComposerUrlCompletion', () => {
	const fetchFn = jest.fn();
	const root = document.createElement('div');

	beforeEach(() => {
		fetchFn.mockReset();
		mockUseUrlCompletions.mockReturnValue([{}, fetchFn]);
		mockTextBefore.mockReset();
		mockGetCaret.mockReturnValue(null);
		mockReadSegments.mockReturnValue([]);
		mockInsert.mockReset();
	});

	/** 渲染 hook（scheme 门禁 ['skill']） */
	function setup() {
		return renderHook(() =>
			useComposerUrlCompletion(
				() => jest.fn(),
				{ hero: { current: null }, bottom: { current: root }, inline: { current: null } },
				{ threadId: 't1', schemes: ['skill'] },
			),
		);
	}

	it('键入 scheme:// 令牌打开菜单并防抖拉候选', async () => {
		mockTextBefore.mockReturnValue('see skill://alp');
		fetchFn.mockResolvedValue({ data: { items: [{ value: 'alpha' }, { value: 'alpine' }] } });
		const { result } = setup();

		act(() => result.current.syncUrlFromRich(root, 'bottom'));
		expect(result.current.urlMenuOpen).toBe(true);
		expect(fetchFn).not.toHaveBeenCalled();

		await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
		expect(fetchFn.mock.calls[0][0].data).toMatchObject({ op: 'complete', scheme: 'skill', query: 'alp', threadId: 't1' });
		await waitFor(() =>
			expect(result.current.urlMenuItems.map((item) => item.value)).toEqual(['skill://alpha', 'skill://alpine']),
		);
	});

	it('非注册 scheme 不打开菜单', () => {
		mockTextBefore.mockReturnValue('cfg://agent');
		const { result } = setup();
		act(() => result.current.syncUrlFromRich(root, 'bottom'));
		expect(result.current.urlMenuOpen).toBe(false);
	});

	it('序号防竞态：旧请求晚到被丢弃', async () => {
		mockTextBefore.mockReturnValue('skill://a');
		let resolveFirst: (value: unknown) => void = () => undefined;
		fetchFn.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
		const { result } = setup();
		act(() => result.current.syncUrlFromRich(root, 'bottom'));
		await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1));
		// info 第二次键入触发新请求（序号递增）
		mockTextBefore.mockReturnValue('skill://ab');
		fetchFn.mockResolvedValueOnce({ data: { items: [{ value: 'abc' }] } });
		act(() => result.current.syncUrlFromRich(root, 'bottom'));
		await waitFor(() =>
			expect(result.current.urlMenuItems.map((item) => item.value)).toEqual(['skill://abc']),
		);
		// info 旧请求此刻返回，应被序号门丢弃（不覆盖新结果）
		await act(async () => {
			resolveFirst({ data: { items: [{ value: 'old' }] } });
		});
		expect(result.current.urlMenuItems.map((item) => item.value)).toEqual(['skill://abc']);
	});

	it('上下键高亮 + 回车插入选中项', async () => {
		mockTextBefore.mockReturnValue('skill://alp');
		fetchFn.mockResolvedValue({ data: { items: [{ value: 'alpha' }, { value: 'alpine' }] } });
		const { result } = setup();
		act(() => result.current.syncUrlFromRich(root, 'bottom'));
		await waitFor(() => expect(result.current.urlMenuItems).toHaveLength(2));

		act(() => { result.current.handleUrlKeyDown(keyEvent('ArrowDown')); });
		expect(result.current.urlMenuHighlight).toBe(1);
		act(() => { result.current.handleUrlKeyDown(keyEvent('ArrowUp')); });
		expect(result.current.urlMenuHighlight).toBe(0);
		act(() => { result.current.handleUrlKeyDown(keyEvent('Enter')); });
		expect(mockInsert).toHaveBeenCalledWith(root, 'skill://alpha', expect.anything(), false);
		expect(result.current.urlMenuOpen).toBe(false);
	});

	it('目录候选级联：插入后菜单保持开启（续触下一级）', async () => {
		mockTextBefore.mockReturnValue('skill://sub');
		fetchFn.mockResolvedValue({ data: { items: [{ value: 'sub/' }] } });
		const { result } = setup();
		act(() => result.current.syncUrlFromRich(root, 'bottom'));
		await waitFor(() => expect(result.current.urlMenuItems).toHaveLength(1));
		// info 目录插入后令牌变为 scheme://sub/，菜单应续开
		mockTextBefore.mockReturnValue('skill://sub/');
		act(() => { result.current.handleUrlKeyDown(keyEvent('Enter')); });
		expect(mockInsert).toHaveBeenCalledWith(root, 'skill://sub/', expect.anything(), true);
		expect(result.current.urlMenuOpen).toBe(true);
	});

	it('Esc 关闭菜单', async () => {
		mockTextBefore.mockReturnValue('skill://alp');
		fetchFn.mockResolvedValue({ data: { items: [{ value: 'alpha' }] } });
		const { result } = setup();
		act(() => result.current.syncUrlFromRich(root, 'bottom'));
		await waitFor(() => expect(result.current.urlMenuItems).toHaveLength(1));
		act(() => { result.current.handleUrlKeyDown(keyEvent('Escape')); });
		expect(result.current.urlMenuOpen).toBe(false);
	});
});
