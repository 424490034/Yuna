/**
 * ExplorerOpenEditorsHeader 测试 — 折叠开关、未保存徽标、动作区启禁用与回调：
 * 保存全部在无可保存项或保存中禁用；保存中关闭全部禁用；徽标点击激活首个脏标签。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import {
	ExplorerOpenEditorsHeader,
	type ExplorerOpenEditorsHeaderProps,
} from '../../../../../../agent-chat/src/explorer/components/ExplorerOpenEditorsHeader';

/** 渲染分节头（useI18n 需要 Provider 包裹） */
function renderHeader(overrides: Partial<ExplorerOpenEditorsHeaderProps> = {}): void {
	render(
		<I18nProvider>
			<ExplorerOpenEditorsHeader
				expanded
				dirtyCount={0}
				sortOrder="editorOrder"
				canSaveAll={false}
				onToggle={jest.fn()}
				onActivateFirstDirty={jest.fn()}
				onCycleSort={jest.fn()}
				onSaveAll={jest.fn()}
				onCloseAll={jest.fn()}
				{...overrides}
			/>
		</I18nProvider>,
	);
}

describe('折叠开关', () => {
	it('点击标题回传切换折叠', () => {
		const onToggle = jest.fn();
		renderHeader({ onToggle });
		fireEvent.click(screen.getByRole('button', { name: '已打开的编辑器' }));
		expect(onToggle).toHaveBeenCalledTimes(1);
	});

	it('折叠态 aria-expanded=false', () => {
		renderHeader({ expanded: false });
		expect(screen.getByRole('button', { name: '已打开的编辑器' })).toHaveAttribute('aria-expanded', 'false');
	});
});

describe('未保存徽标', () => {
	it('无脏标签不渲染徽标', () => {
		renderHeader({ dirtyCount: 0 });
		expect(screen.queryByLabelText('0 未保存')).toBeNull();
	});

	it('有脏标签时渲染徽标并回传激活动作', () => {
		const onActivateFirstDirty = jest.fn();
		renderHeader({ dirtyCount: 2, onActivateFirstDirty });
		fireEvent.click(screen.getByLabelText('2 未保存'));
		expect(onActivateFirstDirty).toHaveBeenCalledTimes(1);
	});
});

describe('动作区启禁用', () => {
	it('无可保存项时保存全部禁用，关闭全部可用', () => {
		renderHeader({ canSaveAll: false });
		expect(screen.getByLabelText('保存全部')).toBeDisabled();
		expect(screen.getByLabelText('关闭全部')).not.toBeDisabled();
	});

	it('保存中：保存按钮显示进行中文案并禁用，关闭全部同步禁用', () => {
		renderHeader({ canSaveAll: true, saving: true });
		const saving = screen.getByLabelText('正在保存…');
		expect(saving).toBeDisabled();
		expect(saving).toHaveAttribute('aria-busy', 'true');
		expect(screen.getByLabelText('关闭全部')).toBeDisabled();
	});

	it('可保存且未保存中时保存全部回传动作', () => {
		const onSaveAll = jest.fn();
		renderHeader({ canSaveAll: true, onSaveAll });
		fireEvent.click(screen.getByLabelText('保存全部'));
		expect(onSaveAll).toHaveBeenCalledTimes(1);
	});

	it('排序按钮回传轮换动作', () => {
		const onCycleSort = jest.fn();
		renderHeader({ onCycleSort });
		fireEvent.click(screen.getByLabelText('按编辑器顺序排序'));
		expect(onCycleSort).toHaveBeenCalledTimes(1);
	});
});
