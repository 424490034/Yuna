import { render, fireEvent } from '@testing-library/react';

// jsdom 下 react-dom/server 不可用：mock 文件图标
jest.mock('../../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => <span data-testid="file-icon" />,
}));

// mock shell 上下文（git 着色数据不在本测试范围）
jest.mock('../../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellGitFiles: () => ({ gitPathStatus: {} }),
}));

import { EditorGroupView } from '../EditorGroupView';
import type { EditorTab } from '../../../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 构造测试 tab */
const mkTab = (id: string): EditorTab => ({ id, filePath: id.replace('tab:', ''), dirty: false });

/** 空组渲染参数（公共默认） */
const emptyProps = {
	groupId: 'g1',
	isActiveGroup: true,
	tabs: [] as EditorTab[],
	activeTabId: null,
	onSelectTab: () => undefined,
	onCloseTab: () => undefined,
};

describe('空组交互（双击/中键/overlay 挂载）', () => {
	it('空组双击触发 onEmptyGroupDoubleClick', () => {
		const onDoubleClick = jest.fn();
		const { container } = render(<EditorGroupView {...emptyProps} onEmptyGroupDoubleClick={onDoubleClick} />);
		fireEvent.doubleClick(container.querySelector('.ref-editor-group')!);
		expect(onDoubleClick).toHaveBeenCalledWith('g1');
	});

	it('非空组双击不触发新建回调', () => {
		const onDoubleClick = jest.fn();
		const { container } = render(
			<EditorGroupView {...emptyProps} tabs={[mkTab('tab:a')]} onEmptyGroupDoubleClick={onDoubleClick} />
		);
		fireEvent.doubleClick(container.querySelector('.ref-editor-group')!);
		expect(onDoubleClick).not.toHaveBeenCalled();
	});

	/** 派发原生 auxClick（jsdom testing-library 无 auxClick 快捷方法） */
	function fireAuxClick(el: Element, button: number): void {
		el.dispatchEvent(
			new MouseEvent('auxclick', { bubbles: true, cancelable: true, button, buttons: button === 1 ? 4 : 1 })
		);
	}

	it('空组中键触发关闭（缺省回落 onCloseEmptyGroup）', () => {
		const onClose = jest.fn();
		const { container } = render(<EditorGroupView {...emptyProps} onCloseEmptyGroup={onClose} />);
		fireAuxClick(container.querySelector('.ref-editor-group')!, 1);
		expect(onClose).toHaveBeenCalledWith('g1');
	});

	it('空组中键优先走 onEmptyGroupMiddleClick', () => {
		const onMiddle = jest.fn();
		const onClose = jest.fn();
		const { container } = render(
			<EditorGroupView {...emptyProps} onCloseEmptyGroup={onClose} onEmptyGroupMiddleClick={onMiddle} />
		);
		fireAuxClick(container.querySelector('.ref-editor-group')!, 1);
		expect(onMiddle).toHaveBeenCalledWith('g1');
		expect(onClose).not.toHaveBeenCalled();
	});

	it('左键 auxClick 不触发关闭', () => {
		const onClose = jest.fn();
		const { container } = render(<EditorGroupView {...emptyProps} onCloseEmptyGroup={onClose} />);
		fireAuxClick(container.querySelector('.ref-editor-group')!, 0);
		expect(onClose).not.toHaveBeenCalled();
	});

	it('拖拽进入渲染 overlay 方位块（dataTransfer 带 tab 载荷）', () => {
		const { container } = render(<EditorGroupView {...emptyProps} />);
		const group = container.querySelector('.ref-editor-group')!;
		const dt = {
			types: ['application/x-yuna-editor-tab'],
			dropEffect: 'move',
		};
		fireEvent.dragOver(group, { dataTransfer: dt, clientX: 10, clientY: 10 });
		expect(container.querySelector('.ref-editor-drop-overlay')).not.toBeNull();
	});

	it('dragleave 离组后 overlay 消失', () => {
		const { container } = render(<EditorGroupView {...emptyProps} />);
		const group = container.querySelector('.ref-editor-group')!;
		const dt = { types: ['application/x-yuna-editor-tab'], dropEffect: 'move' };
		fireEvent.dragOver(group, { dataTransfer: dt, clientX: 10, clientY: 10 });
		expect(container.querySelector('.ref-editor-drop-overlay')).not.toBeNull();
		fireEvent.dragLeave(group, { dataTransfer: dt, relatedTarget: null });
		expect(container.querySelector('.ref-editor-drop-overlay')).toBeNull();
	});

	it('无 tab 载荷的 dragover 不渲染 overlay', () => {
		const { container } = render(<EditorGroupView {...emptyProps} />);
		const group = container.querySelector('.ref-editor-group')!;
		fireEvent.dragOver(group, { dataTransfer: { types: ['text/plain'], dropEffect: 'none' }, clientX: 10, clientY: 10 });
		expect(container.querySelector('.ref-editor-drop-overlay')).toBeNull();
	});

	it('Ctrl 点击标签区拦截默认激活并触发多选切换', () => {
		const onToggle = jest.fn();
		const { container } = render(
			<EditorGroupView
				{...emptyProps}
				tabs={[mkTab('tab:a')]}
				onToggleSelection={onToggle}
			/>
		);
		// 派发在 slot 上冒泡到容器（捕获阶段处理器在容器先于 slot 触发）
		fireEvent.mouseDown(container.querySelector('[role="tab"]')!, {
			button: 0,
			ctrlKey: true,
		});
		expect(onToggle).toHaveBeenCalledWith('g1', 'tab:a');
	});

	it('Shift 点击标签区触发范围选', () => {
		const onRange = jest.fn();
		const { container } = render(
			<EditorGroupView
				{...emptyProps}
				tabs={[mkTab('tab:a')]}
				onRangeSelection={onRange}
			/>
		);
		fireEvent.mouseDown(container.querySelector('[role="tab"]')!, {
			button: 0,
			shiftKey: true,
		});
		expect(onRange).toHaveBeenCalledWith('g1', 'tab:a');
	});

	it('无修饰键 mouseup 触发多选清除上报（清除判定由 glue 侧裁决）', () => {
		const onClear = jest.fn();
		const { container } = render(
			<EditorGroupView {...emptyProps} onMouseUpClearSelection={onClear} />
		);
		fireEvent.mouseUp(container.querySelector('.ref-editor-group')!, { ctrlKey: false, shiftKey: false });
		expect(onClear).toHaveBeenCalledWith('g1');
	});

	it('带修饰键 mouseup 不触发清除上报', () => {
		const onClear = jest.fn();
		const { container } = render(
			<EditorGroupView {...emptyProps} onMouseUpClearSelection={onClear} />
		);
		fireEvent.mouseUp(container.querySelector('.ref-editor-group')!, { ctrlKey: true, shiftKey: false });
		expect(onClear).not.toHaveBeenCalled();
	});
});
