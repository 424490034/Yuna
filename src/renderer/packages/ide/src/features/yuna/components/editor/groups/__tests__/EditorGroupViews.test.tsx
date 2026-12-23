import { render, screen, fireEvent } from '@testing-library/react';

// jsdom 下 react-dom/server 不可用：mock 文件图标（本测试只关注标签结构与交互）
jest.mock('../../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => <span data-testid="file-icon" />,
}));

// mock shell 上下文（git 着色数据不在本测试范围）
jest.mock('../../../../../../../../agent-chat/src/components/shell/appShellContexts', () => ({
	useAppShellGitFiles: () => ({ gitPathStatus: {} }),
}));

import { EditorGroupView } from '../EditorGroupView';
import { EditorTabsControl } from '../EditorTabsControl';
import type { EditorTab } from '../../../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 构造测试 tab */
const mkTab = (id: string): EditorTab => ({
	id,
	filePath: id.replace('tab:', ''),
	dirty: id === 'tab:b',
});

describe('EditorTabsControl', () => {
	it('渲染组内全部标签并高亮活动项', () => {
		const tabs = [mkTab('tab:a'), mkTab('tab:b')];
		const { container } = render(
			<EditorTabsControl
				groupId="g1"
				tabs={tabs}
				activeTabId="tab:b"
				onSelect={() => undefined}
				onClose={() => undefined}
			/>
		);
		const items = container.querySelectorAll('.ref-tab-item');
		expect(items.length).toBe(2);
		expect(items[1].className).toContain('is-active');
	});

	it('空组不渲染标签条', () => {
		const { container } = render(
			<EditorTabsControl groupId="g1" tabs={[]} activeTabId={null} onSelect={() => undefined} onClose={() => undefined} />
		);
		expect(container.querySelector('.ref-tab-bar')).toBeNull();
	});

	it('点击标签触发 onSelect(groupId, tabId)', () => {
		const onSelect = jest.fn();
		render(
			<EditorTabsControl
				groupId="g9"
				tabs={[mkTab('tab:a')]}
				activeTabId={null}
				onSelect={onSelect}
				onClose={() => undefined}
			/>
		);
		fireEvent.click(screen.getByRole('tab'));
		expect(onSelect).toHaveBeenCalledWith('g9', 'tab:a');
	});

	it('点击关闭钮触发 onClose(groupId, tabId)', () => {
		const onClose = jest.fn();
		const { container } = render(
			<EditorTabsControl
				groupId="g3"
				tabs={[mkTab('tab:x')]}
				activeTabId={null}
				onSelect={() => undefined}
				onClose={onClose}
			/>
		);
		fireEvent.mouseDown(container.querySelector('.ref-tab-close')!, { button: 0 });
		expect(onClose).toHaveBeenCalledWith('g3', 'tab:x');
	});

	it('dirty 标签显示脏指示点', () => {
		const { container } = render(
			<EditorTabsControl
				groupId="g1"
				tabs={[mkTab('tab:b')]}
				activeTabId={null}
				onSelect={() => undefined}
				onClose={() => undefined}
			/>
		);
		const slot = container.querySelector('.ref-tab-dot-slot');
		expect(slot).not.toBeNull();
		expect(slot?.querySelector('.ref-tab-dot')).not.toBeNull();
	});

	it('fixed 模式把标签宽度设置写入 CSS 变量', () => {
		const { container } = render(
			<EditorTabsControl
				groupId="g1"
				tabs={[mkTab('tab:a')]}
				activeTabId="tab:a"
				onSelect={() => undefined}
				onClose={() => undefined}
				tabSizing="fixed"
				tabSizingFixedMinWidth={64}
				tabSizingFixedMaxWidth={200}
			/>
		);
		const bar = container.querySelector('.ref-editor-group-tabs') as HTMLElement;
		expect(bar.getAttribute('data-tab-sizing')).toBe('fixed');
		expect(bar.style.getPropertyValue('--ref-tab-fixed-min-width')).toBe('64px');
		expect(bar.style.getPropertyValue('--ref-tab-fixed-max-width')).toBe('200px');
	});

	it('容器宽度不足时渲染溢出下拉入口', () => {
		const scrollWidthSpy = jest.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(500);
		const clientWidthSpy = jest.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
		try {
			const { container } = render(
				<EditorTabsControl
					groupId="g1"
					tabs={[mkTab('tab:a'), mkTab('tab:b')]}
					activeTabId="tab:a"
					onSelect={() => undefined}
					onClose={() => undefined}
				/>
			);
			expect(container.querySelector('.ref-editor-group-tabs-overflow-btn')).not.toBeNull();
		} finally {
			scrollWidthSpy.mockRestore();
			clientWidthSpy.mockRestore();
		}
	});
});

describe('EditorGroupView', () => {
	it('活动组渲染 active 样式 + 内容容器上报回调被调用', () => {
		const contentRef = jest.fn();
		render(
			<EditorGroupView
				groupId="g2"
				isActiveGroup
				tabs={[mkTab('tab:a')]}
				activeTabId="tab:a"
				onSelectTab={() => undefined}
				onCloseTab={() => undefined}
				contentRef={contentRef}
			/>
		);
		expect(document.querySelector('.ref-editor-group.is-active')).not.toBeNull();
		expect(contentRef).toHaveBeenCalled();
	});

	it('空组渲染水印容器；非活动空组显示关闭钮并回调', () => {
		const onCloseEmptyGroup = jest.fn();
		const { container } = render(
			<EditorGroupView
				groupId="g5"
				isActiveGroup={false}
				tabs={[]}
				activeTabId={null}
				onSelectTab={() => undefined}
				onCloseTab={() => undefined}
				onCloseEmptyGroup={onCloseEmptyGroup}
				contentRef={() => undefined}
			/>
		);
		expect(container.querySelector('.ref-editor-group-empty')).not.toBeNull();
		fireEvent.click(container.querySelector('.ref-editor-group-empty-close')!);
		expect(onCloseEmptyGroup).toHaveBeenCalledWith('g5');
	});

	it('失活组渲染 inactive 样式', () => {
		const { container } = render(
			<EditorGroupView
				groupId="g7"
				isActiveGroup={false}
				tabs={[mkTab('tab:a')]}
				activeTabId={null}
				onSelectTab={() => undefined}
				onCloseTab={() => undefined}
				contentRef={() => undefined}
			/>
		);
		expect(container.querySelector('.ref-editor-group.is-inactive')).not.toBeNull();
	});
});
