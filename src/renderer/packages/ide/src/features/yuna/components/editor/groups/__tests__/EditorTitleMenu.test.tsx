import { render, screen, fireEvent } from '@testing-library/react';
import { EditorTitleMenu } from '../EditorTitleMenu';
import type { EditorTitleMenuEntry } from '../EditorTitleMenu';

/** 基础菜单条目（含分隔线/勾选/禁用/键位标注全覆盖） */
const ENTRIES: EditorTitleMenuEntry[] = [
	{ kind: 'item', id: 'toggleDiffLayout', label: '切换内联视图' },
	{ kind: 'item', id: 'toggleBreadcrumbs', label: '切换痕迹导航', checked: true },
	{ kind: 'separator' },
	{ kind: 'item', id: 'closeAll', label: '全部关闭', keybinding: 'Ctrl+K W' },
	{ kind: 'item', id: 'configureEditors', label: '配置编辑器', disabled: true },
];

describe('EditorTitleMenu', () => {
	it('渲染动作项/勾选态/键位标注与分隔线', () => {
		const { container } = render(<EditorTitleMenu x={10} y={10} entries={ENTRIES} onAction={() => undefined} onClose={() => undefined} />);
		const items = screen.getAllByRole('menuitemcheckbox');
		expect(items).toHaveLength(4);
		// 勾选态
		expect(items[1].getAttribute('aria-checked')).toBe('true');
		expect(items[0].getAttribute('aria-checked')).toBe('false');
		// 键位标注
		expect(screen.getByText('Ctrl+K W')).toBeDefined();
		// 分隔线
		expect(container.querySelectorAll('.ref-editor-title-menu-sep')).toHaveLength(1);
	});

	it('点击动作项回调 id 并关闭菜单', () => {
		const onAction = jest.fn();
		const onClose = jest.fn();
		render(<EditorTitleMenu x={10} y={10} entries={ENTRIES} onAction={onAction} onClose={onClose} />);
		fireEvent.click(screen.getByText('全部关闭'));
		expect(onAction).toHaveBeenCalledWith('closeAll');
		expect(onClose).toHaveBeenCalled();
	});

	it('禁用项不触发回调', () => {
		const onAction = jest.fn();
		render(<EditorTitleMenu x={10} y={10} entries={ENTRIES} onAction={onAction} onClose={() => undefined} />);
		fireEvent.click(screen.getByText('配置编辑器'));
		expect(onAction).not.toHaveBeenCalled();
	});

	it('Escape 关闭菜单', () => {
		const onClose = jest.fn();
		render(<EditorTitleMenu x={10} y={10} entries={ENTRIES} onAction={() => undefined} onClose={onClose} />);
		fireEvent.keyDown(window, { key: 'Escape' });
		expect(onClose).toHaveBeenCalled();
	});

	it('点击菜单外部关闭菜单', () => {
		const onClose = jest.fn();
		const { container } = render(
			<div>
				<div data-testid="outside" />
				<EditorTitleMenu x={10} y={10} entries={ENTRIES} onAction={() => undefined} onClose={onClose} />
			</div>
		);
		fireEvent.mouseDown(container.querySelector('[data-testid="outside"]') as HTMLElement);
		expect(onClose).toHaveBeenCalled();
	});
});
