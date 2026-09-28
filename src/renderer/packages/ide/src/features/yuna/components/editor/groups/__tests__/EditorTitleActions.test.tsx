import { render, screen, fireEvent } from '@testing-library/react';
import { EditorTitleActions } from '../EditorTitleActions';
import type { EditorTitleMenuEntry } from '../EditorTitleMenu';

/** 基础 props（普通态：拆分+更多） */
const baseProps = {
	isDiffMode: false,
	diffHasChanges: false,
	canOpenChanges: false,
	moreEntries: [{ kind: 'item', id: 'toggleBreadcrumbs', label: '切换痕迹导航' }] as EditorTitleMenuEntry[],
	openedEditors: [],
	onOpenFile: () => undefined,
	onPrevChange: () => undefined,
	onNextChange: () => undefined,
	onOpenChanges: () => undefined,
	onSplitRight: () => undefined,
	onMenuAction: () => undefined,
	onSelectOpenedEditor: () => undefined,
};

describe('EditorTitleActions', () => {
	it('普通态渲染拆分+更多按钮，不渲染 diff 导航', () => {
		render(<EditorTitleActions {...baseProps} />);
		expect(screen.getByTitle('Split Editor Right')).toBeDefined();
		expect(screen.getByTitle('More Actions...')).toBeDefined();
		expect(screen.queryByTitle('Open File')).toBeNull();
		expect(screen.queryByTitle('Previous Change')).toBeNull();
		expect(screen.queryByTitle('Next Change')).toBeNull();
	});

	it('diff 态渲染打开文件/上一处更改/下一处更改，有变更时可点', () => {
		render(<EditorTitleActions {...baseProps} isDiffMode diffHasChanges />);
		expect(screen.getByTitle('Open File')).toBeDefined();
		expect(screen.getByTitle('Previous Change')).toBeDefined();
		expect(screen.getByTitle('Next Change')).toBeDefined();
		expect((screen.getByTitle('Previous Change') as HTMLButtonElement).disabled).toBe(false);
	});

	it('diff 无变更时上一处/下一处更改禁用', () => {
		render(<EditorTitleActions {...baseProps} isDiffMode diffHasChanges={false} />);
		expect((screen.getByTitle('Previous Change') as HTMLButtonElement).disabled).toBe(true);
		expect((screen.getByTitle('Next Change') as HTMLButtonElement).disabled).toBe(true);
	});

	it('普通态 git 变更文件渲染打开更改按钮', () => {
		render(<EditorTitleActions {...baseProps} canOpenChanges />);
		expect(screen.getByTitle('Open Changes')).toBeDefined();
	});

	it('点击更多弹出菜单，点击菜单项分发动作', () => {
		const onMenuAction = jest.fn();
		render(<EditorTitleActions {...baseProps} onMenuAction={onMenuAction} />);
		fireEvent.click(screen.getByTitle('More Actions...'));
		fireEvent.click(screen.getByText('切换痕迹导航'));
		expect(onMenuAction).toHaveBeenCalledWith('toggleBreadcrumbs');
	});
});
