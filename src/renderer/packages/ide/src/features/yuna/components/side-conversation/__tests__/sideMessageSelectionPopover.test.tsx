/** 选区浮层：两项回调 / 点击外部关闭 / Esc 关闭 / 空文本不渲染 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SideMessageSelectionPopover } from '../../../../../../../agent-chat/src/components/side-conversation/SideMessageSelectionPopover';

/** 既有窗口根容器桩（portal 目标） */
const container = document.createElement('div');

const onAddToComposerMock = jest.fn();
const onAskInSideMock = jest.fn();
const onCloseMock = jest.fn();

/** 标准入参 */
function baseProps() {
	return {
		anchorRect: { left: 100, top: 80, right: 220, bottom: 96 },
		selectedText: '选中片段',
		anchorMessageId: 'msg-1',
		labels: { sendToMain: '发送到主对话', askInSide: '在侧边对话中提问' },
		onAddToComposer: onAddToComposerMock,
		onAskInSide: onAskInSideMock,
		onClose: onCloseMock,
	};
}

/** 挂载浮层 */
function mountPopover(overrides: Partial<Parameters<typeof SideMessageSelectionPopover>[0]> = {}) {
	return render(<SideMessageSelectionPopover {...baseProps()} {...overrides} />, {
		container,
	});
}

beforeEach(() => {
	document.body.innerHTML = '<div id="root"></div>';
	jest.clearAllMocks();
});

afterEach(() => {
	cleanup();
	document.body.innerHTML = '';
});

/** 浮层 portal 落在 #root，查询根节点 */
function getRoot(): HTMLElement | null {
	return document.getElementById('root')?.querySelector('.ref-side-selection-popover') ?? null;
}

it('渲染两项动作并分别回调（携带文本与消息 id）', () => {
	mountPopover();
	fireEvent.click(screen.getByRole('menuitem', { name: '发送到主对话' }));
	expect(onAddToComposerMock).toHaveBeenCalledWith('选中片段', 'msg-1');
	fireEvent.click(screen.getByRole('menuitem', { name: '在侧边对话中提问' }));
	expect(onAskInSideMock).toHaveBeenCalledWith('选中片段', 'msg-1');
});

it('消息 id 缺失时回传 null（宿主退化快照语义）', () => {
	mountPopover({ anchorMessageId: null });
	fireEvent.click(screen.getByRole('menuitem', { name: '发送到主对话' }));
	expect(onAddToComposerMock).toHaveBeenCalledWith('选中片段', null);
});

it('选中文本为空白时不渲染', () => {
	mountPopover({ selectedText: '   ' });
	expect(getRoot()).toBeNull();
});

it('点击浮层外部触发关闭', () => {
	mountPopover();
	fireEvent.mouseDown(document.body, { capture: true });
	expect(onCloseMock).toHaveBeenCalledTimes(1);
});

it('按 Esc 触发关闭', () => {
	mountPopover();
	fireEvent.keyDown(window, { key: 'Escape' });
	expect(onCloseMock).toHaveBeenCalledTimes(1);
});

it('anchorRect 缺失时不渲染', () => {
	mountPopover({ anchorRect: null });
	expect(getRoot()).toBeNull();
});

it('浮层坐标夹取视口边界（右溢出时左移）', () => {
	const originalInnerWidth = window.innerWidth;
	Object.defineProperty(window, 'innerWidth', { configurable: true, value: 200 });
	try {
		act(() => {
			mountPopover({ anchorRect: { left: 100, top: 80, right: 500, bottom: 96 } });
		});
		const root = getRoot();
		expect(root).not.toBeNull();
		// info 视口 200px、浮层宽度 >150，left 应被夹取到 ≤ 200-浮层宽-8
		expect(root?.style.left && Number.parseFloat(root.style.left)).toBeLessThanOrEqual(50);
	} finally {
		Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth });
	}
});
