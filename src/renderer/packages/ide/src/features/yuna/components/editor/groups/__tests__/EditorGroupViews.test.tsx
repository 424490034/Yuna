import { render, screen, fireEvent } from '@testing-library/react';

// jsdom 下 react-dom/server 不可用：mock 文件图标（本测试只关注标签结构与交互）
jest.mock('../../../common/fileTypeIcons', () => ({
	FileTypeIcon: () => <span data-testid="file-icon" />,
}));

// mock shell 上下文（git 着色数据不在本测试范围）
jest.mock('../../../shell/appShellContexts', () => ({
	useAppShellGitFiles: () => ({ gitPathStatus: {} }),
}));

import { EditorGroupView } from '../EditorGroupView';
import { EditorTabsControl } from '../EditorTabsControl';
import type { EditorTab } from '../../EditorTabBar';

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
		expect(container.querySelector('.ref-tab-dot')).not.toBeNull();
	});

	it('双击标签触发 onContextAction keepOpen（预览转正）', () => {
		const onContextAction = jest.fn();
		render(
			<EditorTabsControl
				groupId="g4"
				tabs={[mkTab('tab:p')]}
				activeTabId={null}
				onSelect={() => undefined}
				onClose={() => undefined}
				onContextAction={onContextAction}
			/>
		);
		fireEvent.doubleClick(screen.getByRole('tab'));
		expect(onContextAction).toHaveBeenCalledWith('g4', 'tab:p', 'keepOpen');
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
