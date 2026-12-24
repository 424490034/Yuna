import { fireEvent, render, screen } from '@testing-library/react';
import { EditorQuickSwitcher } from '../../tabs/EditorQuickSwitcher';

// info FileTypeIcon 顶层引入 react-dom/server 与 jsdom 环境互斥，smoke 不渲染图标
jest.mock('../../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => <span data-testid="file-icon" />,
}));

/** 三项列表（MRU 序） */
const items = [
	{ id: 'tab:a', label: 'a.ts', filePath: 'd/app/a.ts', dirty: true },
	{ id: 'tab:b', label: 'b.ts', filePath: 'd/app/b.ts' },
	{ id: 'tab:c', label: 'c.md', filePath: 'd/app/c.md', preview: true },
];

describe('EditorQuickSwitcher', () => {
	it('渲染全部列表项（role=option）', () => {
		render(<EditorQuickSwitcher items={items} activeIndex={1} onPick={() => undefined} onCancel={() => undefined} />);
		expect(screen.getAllByRole('option')).toHaveLength(3);
	});

	it('activeIndex 项带 is-active 与 aria-selected', () => {
		render(<EditorQuickSwitcher items={items} activeIndex={1} onPick={() => undefined} onCancel={() => undefined} />);
		const opts = screen.getAllByRole('option');
		expect(opts[1].classList.contains('is-active')).toBe(true);
		expect(opts[1].getAttribute('aria-selected')).toBe('true');
		expect(opts[0].getAttribute('aria-selected')).toBe('false');
	});

	it('点击项回调 tab id', () => {
		const onPick = jest.fn();
		render(<EditorQuickSwitcher items={items} activeIndex={0} onPick={onPick} onCancel={() => undefined} />);
		fireEvent.click(screen.getAllByRole('option')[2]);
		expect(onPick).toHaveBeenCalledWith('tab:c');
	});

	it('空列表不渲染', () => {
		const { container } = render(
			<EditorQuickSwitcher items={[]} activeIndex={0} onPick={() => undefined} onCancel={() => undefined} />
		);
		expect(container.firstChild).toBeNull();
	});

	it('脏项渲染未保存圆点；预览项斜体', () => {
		render(<EditorQuickSwitcher items={items} activeIndex={0} onPick={() => undefined} onCancel={() => undefined} />);
		expect(document.querySelector('.ref-quick-switcher-item-dot')).not.toBeNull();
		expect(document.querySelector('.ref-quick-switcher-item-label.is-preview')).not.toBeNull();
	});

	it('点击遮罩回调取消', () => {
		const onCancel = jest.fn();
		render(<EditorQuickSwitcher items={items} activeIndex={0} onPick={() => undefined} onCancel={onCancel} />);
		fireEvent.mouseDown(screen.getByRole('dialog'));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});
});
