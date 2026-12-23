/**
 * useScmRowMenu 测试：行菜单顺序、可选动作与按分区裁剪。
 */

import type { MouseEvent as ReactMouseEvent } from 'react';
import { act, renderHook } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../agent-chat/src/i18n';
import { useScmRowMenu, type ScmRowMenuHandlers } from '../../../../../../../../agent-chat/src/components/sidebar/scm/useScmRowMenu';
import type { ScmResource, ScmResourceState } from '../../../../../../../../agent-chat/src/components/sidebar/scm/types';

const t = createTranslate('zh-CN');

/** 构造完整行回调集合 */
function buildHandlers(overrides: Partial<ScmRowMenuHandlers> = {}): ScmRowMenuHandlers {
	return {
		onOpenFile: jest.fn(),
		onOpenChange: jest.fn(),
		onOpenMergeEditor: jest.fn(),
		onCopyPath: jest.fn(),
		onReveal: jest.fn(),
		onStage: jest.fn(),
		onUnstage: jest.fn(),
		onDiscard: jest.fn(),
		...overrides,
	};
}

/** 构造右键事件桩 */
function makeEvent(): ReactMouseEvent {
	return {
		preventDefault: jest.fn(),
		stopPropagation: jest.fn(),
		clientX: 12,
		clientY: 34,
	} as unknown as ReactMouseEvent;
}

/** 打开指定分区资源的行菜单并返回菜单项 */
function openMenu(state: ScmResourceState, handlers: ScmRowMenuHandlers) {
	const view = renderHook(() => useScmRowMenu(t, handlers));
	const resource: ScmResource = { rel: 'src/a.ts', xy: ' M', label: 'M', state };
	act(() => view.result.current.openRowMenu(resource, makeEvent()));
	return { ...view, items: view.result.current.rowMenuItems };
}

/** 打开菜单并携带分区选中集合快照 */
function openMenuWithSelection(state: ScmResourceState, handlers: ScmRowMenuHandlers, selection: string[]) {
	const view = renderHook(() =>
		useScmRowMenu(t, handlers, { resolveSelection: () => selection })
	);
	const resource: ScmResource = { rel: 'src/a.ts', xy: '??', label: 'U', state };
	act(() => view.result.current.openRowMenu(resource, makeEvent()));
	return { ...view, items: view.result.current.rowMenuItems };
}

describe('useScmRowMenu 行菜单', () => {
	it('工作区变更按 VS Code 顺序展示菜单项', () => {
		const handlers = buildHandlers();
		const { items, result } = openMenu('workingTree', handlers);

		expect(result.current.rowMenu).toMatchObject({ x: 12, y: 34, rel: 'src/a.ts' });
		expect(items.map((item) => item.key)).toEqual([
			'openChange',
			'openFile',
			'stage',
			'discard',
			'revealInOs',
			'copyPath',
		]);
		expect(items.map((item) => item.label)).toEqual([
			'打开更改',
			'打开文件',
			'暂存更改',
			'放弃更改',
			'在文件资源管理器中显示',
			'复制路径',
		]);
		expect(items.find((item) => item.key === 'stage')?.separatorBefore).toBe(true);
		expect(items.find((item) => item.key === 'discard')?.danger).toBe(true);
		expect(items.find((item) => item.key === 'copyPath')?.separatorBefore).toBe(false);
	});

	it('提供可选回调时插入打开 HEAD 与工作区比较', () => {
		const handlers = buildHandlers({
			onOpenFileHead: jest.fn(),
			onCompareWithWorkspace: jest.fn(),
		});
		const { items } = openMenu('workingTree', handlers);

		expect(items.map((item) => item.key)).toEqual([
			'openChange',
			'openFile',
			'openFileHead',
			'stage',
			'discard',
			'compareWithWorkspace',
			'revealInOs',
			'copyPath',
		]);
		expect(items.find((item) => item.key === 'openFileHead')?.label).toBe('打开文件（HEAD）');
		expect(items.find((item) => item.key === 'compareWithWorkspace')?.label).toBe('与工作区比较');
		expect(items.find((item) => item.key === 'compareWithWorkspace')?.separatorBefore).toBe(true);
	});

	it('已暂存分区仅提供取消暂存', () => {
		const { items } = openMenu('index', buildHandlers());

		expect(items.map((item) => item.key)).toEqual(['openChange', 'openFile', 'unstage', 'revealInOs', 'copyPath']);
		expect(items.find((item) => item.key === 'unstage')?.label).toBe('取消暂存更改');
	});

	it('未跟踪分区提供暂存与丢弃', () => {
		const { items } = openMenu('untracked', buildHandlers());

		expect(items.map((item) => item.key)).toEqual(['openChange', 'openFile', 'stage', 'discard', 'revealInOs', 'copyPath']);
	});

	it('冲突分区提供合并编辑器入口', () => {
		const { items } = openMenu('merge', buildHandlers());

		expect(items.map((item) => item.key)).toEqual([
			'openChange',
			'openFile',
			'openMergeEditor',
			'revealInOs',
			'copyPath',
		]);
	});

	it('菜单项点击转发到对应行回调', () => {
		const handlers = buildHandlers();
		const { items } = openMenu('workingTree', handlers);

		act(() => {
			items.find((item) => item.key === 'stage')?.onClick?.();
		});

		expect(handlers.onStage).toHaveBeenCalledWith('src/a.ts');
	});

	it('打开 HEAD 与工作区比较点击转发目标路径', () => {
		const handlers = buildHandlers({
			onOpenFileHead: jest.fn(),
			onCompareWithWorkspace: jest.fn(),
		});
		const { items } = openMenu('workingTree', handlers);

		act(() => {
			items.find((item) => item.key === 'openFileHead')?.onClick?.();
			items.find((item) => item.key === 'compareWithWorkspace')?.onClick?.();
		});

		expect(handlers.onOpenFileHead).toHaveBeenCalledWith('src/a.ts');
		expect(handlers.onCompareWithWorkspace).toHaveBeenCalledWith('src/a.ts');
	});

	it('未跟踪分区提供添加到 .gitignore 项且位于丢弃之后', () => {
		const handlers = buildHandlers({ onAddToGitignore: jest.fn() });
		const { items } = openMenu('untracked', handlers);

		expect(items.map((item) => item.key)).toEqual([
			'openChange',
			'openFile',
			'stage',
			'discard',
			'addToGitignore',
			'revealInOs',
			'copyPath',
		]);
		expect(items.find((item) => item.key === 'addToGitignore')?.label).toBe('添加到 .gitignore');
		expect(items.find((item) => item.key === 'addToGitignore')?.separatorBefore).toBe(true);
	});

	it('其他分区不渲染添加到 .gitignore 项', () => {
		const handlers = buildHandlers({ onAddToGitignore: jest.fn() });
		const { items } = openMenu('workingTree', handlers);

		expect(items.find((item) => item.key === 'addToGitignore')).toBeUndefined();
	});

	it('添加到 .gitignore 单行转发目标行路径', () => {
		const handlers = buildHandlers({ onAddToGitignore: jest.fn() });
		const { items } = openMenu('untracked', handlers);

		act(() => {
			items.find((item) => item.key === 'addToGitignore')?.onClick?.();
		});

		expect(handlers.onAddToGitignore).toHaveBeenCalledWith(['src/a.ts']);
	});

	it('多选右键转发分区选中集合', () => {
		const handlers = buildHandlers({ onAddToGitignore: jest.fn() });
		const { items } = openMenuWithSelection('untracked', handlers, ['a.ts', 'b.ts', 'c.ts']);

		act(() => {
			items.find((item) => item.key === 'addToGitignore')?.onClick?.();
		});

		expect(handlers.onAddToGitignore).toHaveBeenCalledWith(['a.ts', 'b.ts', 'c.ts']);
	});

	it('提供回调时渲染查看文件历史并转发目标路径', () => {
		const handlers = buildHandlers({ onOpenFileHistory: jest.fn() });
		const { items } = openMenu('workingTree', handlers);

		expect(items.map((item) => item.key)).toEqual([
			'openChange',
			'openFile',
			'openFileHistory',
			'stage',
			'discard',
			'revealInOs',
			'copyPath',
		]);
		expect(items.find((item) => item.key === 'openFileHistory')?.label).toBe('查看文件历史');

		act(() => {
			items.find((item) => item.key === 'openFileHistory')?.onClick?.();
		});

		expect(handlers.onOpenFileHistory).toHaveBeenCalledWith('src/a.ts');
	});

	it('缺省回调时不渲染查看文件历史项', () => {
		const { items } = openMenu('workingTree', buildHandlers());

		expect(items.find((item) => item.key === 'openFileHistory')).toBeUndefined();
	});
});
