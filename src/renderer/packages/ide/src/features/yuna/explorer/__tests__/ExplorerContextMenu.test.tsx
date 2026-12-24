/**
 * ExplorerContextMenu RTL 测试 — 文件行菜单分组项顺序 / 重命名触发 / 添加到对话回调 /
 * 目录行与空白区分支（plan Task 10 Step 3）。
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ExplorerContextMenu, type ExplorerContextMenuProps, type ExplorerMenuRunner } from '../../../../../../agent-chat/src/explorer/ExplorerContextMenu';
import { setCompareSelection, clearCompareSelection, type ExplorerCompareSelection } from '../../../../../../agent-chat/src/explorer/compareSelection';
import type { ExplorerRow } from '../../../../../../agent-chat/src/explorer/flattenRows';
import { MAIN_ROOT_KEY } from '../../../../../../agent-chat/src/utils/workspaceFolders';

/** 测试内注入比较基线（直接写模块级 store；act 包裹避免订阅更新告警） */
function applyCompareSelection(sel: ExplorerCompareSelection): void {
	act(() => {
		setCompareSelection(sel);
	});
}

/** 测试后清空比较基线（恢复模块级 store 初态） */
function resetCompareSelection(): void {
	act(() => {
		clearCompareSelection();
	});
}

/** 构造行 fixture（key = rootKey:rel，与 flattenRows 命名一致） */
function makeRow(rel: string, kind: 'file' | 'dir'): ExplorerRow {
	return {
		key: `rk:${rel}`,
		node: {
			rel,
			name: rel.split('/').pop() ?? rel,
			kind,
			rootKey: 'rk',
			parent: null,
			children: kind === 'dir' ? [] : null,
			loaded: kind === 'dir',
			ignored: false,
			mtimeMs: 0,
		},
		depth: 1,
		trail: [],
		isTruncationMarker: false,
		nestedCount: 0,
	};
}

/** 动作闭包桩（每字段独立 jest.fn 便于定向断言） */
function makeRunner(): ExplorerMenuRunner {
	return {
		newFile: jest.fn(),
		newFolder: jest.fn(),
		openToSide: jest.fn(),
		openInBrowser: jest.fn(),
		openWithEditor: jest.fn(),
		openWithSystem: jest.fn(),
		revealInOs: jest.fn(),
		openInTerminal: jest.fn(),
		openInExternalEditor: jest.fn(),
		findInFolder: jest.fn(),
		cut: jest.fn(),
		copy: jest.fn(),
		paste: jest.fn(),
		copyPath: jest.fn(),
		copyRelativePath: jest.fn(),
		rename: jest.fn(),
		trash: jest.fn(),
		deletePermanent: jest.fn(),
	};
}

/** 基础 props（文件行 a.ts + 空剪贴板 + 文件菜单锚点） */
function makeProps(over: Partial<ExplorerContextMenuProps> = {}): ExplorerContextMenuProps & { runner: ExplorerMenuRunner } {
	const runner = makeRunner();
	return {
		menu: { x: 10, y: 10, row: makeRow('a.ts', 'file') },
		clipboard: null,
		treeRootKey: 'rk',
		onAddToChat: jest.fn(),
		onClose: jest.fn(),
		...over,
		runner,
	};
}

/** 包 I18nProvider 渲染（useI18n 依赖 Provider 上下文） */
function renderMenu(props: ExplorerContextMenuProps): void {
	render(
		<I18nProvider>
			<ExplorerContextMenu {...props} />
		</I18nProvider>,
	);
}

/** 读取菜单项标签文本（首个 span 为 ItemLabel，跳过 keybinding） */
function labelOf(el: HTMLElement): string {
	return el.querySelector('span')?.textContent ?? '';
}

describe('ExplorerContextMenu（plan Task 10 Step 3）', () => {
	it('文件行菜单：分组项齐全且顺序符合 B7.1 组序', () => {
		renderMenu(makeProps());
		const labels = screen.getAllByRole('menuitem').map((el) => labelOf(el));
		expect(labels).toEqual([
			'在侧边打开',
			'在浏览器中打开',
			'编辑器打开（内置）',
			'系统默认程序',
			'外部工具',
			'选择以进行比较',
			'在文件资源管理器中显示',
			'在集成终端中打开',
			'复制路径',
			'复制相对路径',
			'剪切',
			'复制',
			'粘贴',
			'重命名...',
			'删除',
			'将文件添加到 Yuna 对话',
			'将文件添加到新 Yuna 对话',
		]);
	});

	it('点击「重命名...」触发 runner.rename 并关闭菜单', () => {
		const props = makeProps();
		renderMenu(props);
		fireEvent.mouseDown(screen.getByText('重命名...'));
		expect(props.runner.rename).toHaveBeenCalledTimes(1);
		expect(props.onClose).toHaveBeenCalledTimes(1);
	});

	it('点击「将文件添加到 Yuna 对话」调用 onAddToChat(rel, false, false)', () => {
		const props = makeProps();
		renderMenu(props);
		fireEvent.mouseDown(screen.getByText('将文件添加到 Yuna 对话'));
		expect(props.onAddToChat).toHaveBeenCalledWith('a.ts', false, false, undefined);
	});

	it('根行「将文件夹添加到 Yuna 对话」以 relPath=「.」+ 根名 label 调用 onAddToChat', () => {
		// info 根行 rel=''：应映射为 '.' 并携带根显示名，避免下游生成空 tag
		const rootRow: ExplorerRow = {
			key: 'rk:',
			node: { rel: '', name: 'my-project', kind: 'dir', rootKey: 'rk', parent: null, children: [], loaded: true, ignored: false, mtimeMs: 0 },
			depth: 0,
			trail: [],
			isTruncationMarker: false,
			nestedCount: 0,
		};
		const props = makeProps({ menu: { x: 10, y: 10, row: rootRow } });
		renderMenu(props);
		fireEvent.mouseDown(screen.getByText('将文件夹添加到 Yuna 对话'));
		expect(props.onAddToChat).toHaveBeenCalledWith('.', true, false, 'my-project');
	});

	it('根行菜单：「剪切」「复制」置灰（根行不进入剪贴板）', () => {
		const rootRow: ExplorerRow = {
			key: 'rk:',
			node: { rel: '', name: 'my-project', kind: 'dir', rootKey: 'rk', parent: null, children: [], loaded: true, ignored: false, mtimeMs: 0 },
			depth: 0,
			trail: [],
			isTruncationMarker: false,
			nestedCount: 0,
		};
		renderMenu(makeProps({ menu: { x: 10, y: 10, row: rootRow } }));
		expect((screen.getByText('剪切').closest('button') as HTMLButtonElement).disabled).toBe(true);
		expect((screen.getByText('复制').closest('button') as HTMLButtonElement).disabled).toBe(true);
	});

	it('目录行菜单：含新建组与在文件夹中查找，无打开到侧边', () => {
		renderMenu(makeProps({ menu: { x: 10, y: 10, row: makeRow('src', 'dir') } }));
		expect(screen.getByText('新建文件...')).toBeTruthy();
		expect(screen.getByText('在文件夹中查找...')).toBeTruthy();
		expect(screen.queryByText('在侧边打开')).toBeNull();
	});

	it('目录行菜单不展示打开方式分组（仅文件行）', () => {
		renderMenu(makeProps({ menu: { x: 10, y: 10, row: makeRow('src', 'dir') } }));
		expect(screen.queryByText('编辑器打开（内置）')).toBeNull();
		expect(screen.queryByText('系统默认程序')).toBeNull();
	});

	it('空白区菜单不展示打开方式与比较分组', () => {
		renderMenu(makeProps({ menu: { x: 10, y: 10, row: null } }));
		expect(screen.queryByText('编辑器打开（内置）')).toBeNull();
		expect(screen.queryByText('选择以进行比较')).toBeNull();
		expect((screen.getByText('剪切').closest('button') as HTMLButtonElement).disabled).toBe(true);
		expect((screen.getByText('粘贴').closest('button') as HTMLButtonElement).disabled).toBe(true);
	});

	it('点击「编辑器打开（内置）」触发 runner.openWithEditor 并关闭菜单', () => {
		const props = makeProps();
		renderMenu(props);
		fireEvent.mouseDown(screen.getByText('编辑器打开（内置）'));
		expect(props.runner.openWithEditor).toHaveBeenCalledTimes(1);
		expect(props.onClose).toHaveBeenCalledTimes(1);
	});

	it('点击「系统默认程序」触发 runner.openWithSystem 并关闭菜单', () => {
		const props = makeProps();
		renderMenu(props);
		fireEvent.mouseDown(screen.getByText('系统默认程序'));
		expect(props.runner.openWithSystem).toHaveBeenCalledTimes(1);
		expect(props.onClose).toHaveBeenCalledTimes(1);
	});

	it('点击「外部工具」触发 runner.openInExternalEditor 并关闭菜单', () => {
		const props = makeProps();
		renderMenu(props);
		fireEvent.mouseDown(screen.getByText('外部工具'));
		expect(props.runner.openInExternalEditor).toHaveBeenCalledTimes(1);
		expect(props.onClose).toHaveBeenCalledTimes(1);
	});

	it('文件行菜单：无基线时无「与选中项比较」项；点击选择基线回调', () => {
		const onSelectForCompare = jest.fn();
		const props = makeProps({ onSelectForCompare });
		renderMenu(props);
		expect(screen.queryByText('与 a.ts 进行比较')).toBeNull();
		fireEvent.mouseDown(screen.getByText('选择以进行比较'));
		expect(onSelectForCompare).toHaveBeenCalledWith({ rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' });
	});
});

describe('ExplorerContextMenu 比较分组（暂存基线注入）', () => {
	it('同根其他文件：「与 <基线名> 进行比较」可点并回调', () => {
		const onCompareWith = jest.fn();
		const sel = { rootKey: 'rk', relPath: 'base.ts', displayName: 'base.ts' };
		applyCompareSelection(sel);
		try {
			const props = makeProps({ onCompareWith });
			renderMenu(props);
			const item = screen.getByText('与 base.ts 进行比较').closest('button') as HTMLButtonElement;
			expect(item.disabled).toBe(false);
			fireEvent.mouseDown(item);
			expect(onCompareWith).toHaveBeenCalledWith(false);
		} finally {
			resetCompareSelection();
		}
	});

	it('跨根文件：比较项置灰且点击不派发', () => {
		const onCompareWith = jest.fn();
		const sel = { rootKey: 'other-root', relPath: 'base.ts', displayName: 'base.ts' };
		applyCompareSelection(sel);
		try {
			const props = makeProps({ onCompareWith });
			renderMenu(props);
			const item = screen.getByText('与 base.ts 进行比较').closest('button') as HTMLButtonElement;
			expect(item.disabled).toBe(true);
			fireEvent.mouseDown(item);
			expect(onCompareWith).not.toHaveBeenCalled();
		} finally {
			resetCompareSelection();
		}
	});

	it('基线即当前文件：不展示比较项（hidden）', () => {
		const sel = { rootKey: 'rk', relPath: 'a.ts', displayName: 'a.ts' };
		applyCompareSelection(sel);
		try {
			renderMenu(makeProps());
			expect(screen.queryByText('与 a.ts 进行比较')).toBeNull();
		} finally {
			resetCompareSelection();
		}
	});
});

describe('主根与参考根的移除入口', () => {
	/** 构造根行（rel 为空表示根节点） */
	function makeRootRow(rootKey: string): ExplorerRow {
		return {
			key: `${rootKey}:`,
			node: { rel: '', name: 'my-project', kind: 'dir', rootKey, parent: null, children: [], loaded: true, ignored: false, mtimeMs: 0 },
			depth: 0,
			trail: [],
			isTruncationMarker: false,
			nestedCount: 0,
		};
	}

	it('参考根根行展示「移除参考项目」并回调 rootKey', () => {
		const onRemoveRoot = jest.fn();
		const props = makeProps({ menu: { x: 10, y: 10, row: makeRootRow('ref-root') }, onRemoveRoot });
		renderMenu(props);
		const item = screen.getByText('移除参考项目');
		fireEvent.mouseDown(item);
		expect(onRemoveRoot).toHaveBeenCalledWith('ref-root');
	});

	it('主根根行不展示「移除参考项目」', () => {
		const onRemoveRoot = jest.fn();
		const props = makeProps({ menu: { x: 10, y: 10, row: makeRootRow(MAIN_ROOT_KEY) }, onRemoveRoot });
		renderMenu(props);
		expect(screen.queryByText('移除参考项目')).toBeNull();
	});
});
