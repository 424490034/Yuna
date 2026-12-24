/**
 * ExplorerTree RTL 测试 — 行渲染数量/单击选中/双击打开/内联新建/空态（plan Task 8 Step 4）。
 * 虚拟滚动在 jsdom 无布局尺寸，mock @tanstack/react-virtual 全量产出虚拟项。
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef, type ReactElement } from 'react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ExplorerTree } from '../../../../../../agent-chat/src/explorer/ExplorerTree';
import type { ExplorerTreeProps, WorkspaceExplorerActions, WorkspaceExplorerHandle } from '../../../../../../agent-chat/src/explorer/types';
import { EXPLORER_DRAG_MIME, setExplorerDragPayload } from '../../../../../../agent-chat/src/utils/explorerDropImport';

// 虚拟滚动桩：jsdom 无布局尺寸，按 count 全量渲染（行高 22）
jest.mock('@tanstack/react-virtual', () => ({
	useVirtualizer: (opts: { count: number }) => ({
		getTotalSize: () => opts.count * 22,
		getVirtualItems: () => Array.from({ length: opts.count }, (_, i) => ({ index: i, start: i * 22, size: 22 })),
		scrollToIndex: jest.fn(),
	}),
}));

/** 目录条目便捷类型 */
type MockEntry = { name: string; isDirectory: boolean; rel: string };

/** 构造 mock shell（invoke 注册目录数据表） */
function createMockShell(dirs: Record<string, MockEntry[]>) {
	/** invoke 桩 */
	const invoke = jest.fn((channel: string, rel: string) => {
		if (channel !== 'fs:listDir') {
			return Promise.resolve(undefined);
		}
		const data = dirs[rel];
		if (!data) {
			return Promise.reject(new Error(`no mock dir: ${rel}`));
		}
		return Promise.resolve({ entries: data, truncated: false, total: data.length });
	});
	return { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
}

/** 构造按根解析的 mock shell（invoke 依据 rootKey + rel 取目录数据；多根合并树用） */
function createMultiRootShell(dirs: Record<string, MockEntry[]>) {
	/** invoke 桩 */
	const invoke = jest.fn((channel: string, rel: string, opts?: { rootKey?: string }) => {
		if (channel !== 'fs:listDir') {
			return Promise.resolve(undefined);
		}
		const key = `${opts?.rootKey ?? ''}:${rel}`;
		const data = dirs[key];
		if (!data) {
			return Promise.reject(new Error(`no mock dir: ${key}`));
		}
		return Promise.resolve({ entries: data, truncated: false, total: data.length });
	});
	return { invoke } as { invoke: jest.Mock } & NonNullable<Window['yunaShell']>;
}

/** 基础 props（根目录含 src 目录与 a.ts，src 内 b.ts） */
function makeProps(over: Partial<ExplorerTreeProps> = {}): ExplorerTreeProps {
	return {
		shell: createMockShell({
			'': [
				{ name: 'src', isDirectory: true, rel: 'src' },
				{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
			],
			src: [{ name: 'b.ts', isDirectory: false, rel: 'src/b.ts' }],
		}),
		roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
		pathStatus: {},
		selectedRel: '',
		fsEpoch: 0,
		onOpenFile: jest.fn(),
		explorerActions: null,
		clipboard: null,
		setClipboard: jest.fn(),
		onFindInFolder: jest.fn(),
		// 测试默认关闭删除确认与恢复过滤查找模式，避免弹窗依赖窗口根容器
		settings: { confirmDelete: false, findMode: 'filter' },
		...over,
	};
}

/** 包 I18nProvider 渲染（useI18n 依赖 Provider 上下文） */
function renderTree(ui: ReactElement) {
	return render(<I18nProvider>{ui}</I18nProvider>);
}

/** 构造动作桥桩（全字段空实现，按用例覆盖） */
function makeActions(over: Partial<WorkspaceExplorerActions> = {}): WorkspaceExplorerActions {
	return {
		openToSide: jest.fn(),
		openInBrowser: jest.fn(),
		openWithDefault: jest.fn(),
		revealInOs: jest.fn(),
		openInTerminal: jest.fn(),
		openInExternalEditor: jest.fn(),
		createEntry: jest.fn().mockResolvedValue(true),
		addToChat: jest.fn(),
		addToNewChat: jest.fn(),
		pasteEntries: jest.fn().mockResolvedValue(true),
		importEntries: jest.fn().mockResolvedValue(true),
		moveEntries: jest.fn().mockResolvedValue(true),
		copyAbsolutePath: jest.fn(),
		copyRelativePath: jest.fn(),
		rename: jest.fn().mockResolvedValue(true),
		trashEntries: jest.fn().mockResolvedValue(true),
		deletePermanentEntries: jest.fn().mockResolvedValue(true),
		compareFiles: jest.fn(),
		...over,
	};
}

/** 等待根目录加载完成（根默认展开 → 3 行可见） */
async function waitForRootLoaded(container: HTMLElement) {
	await waitFor(() => {
		expect(container.querySelectorAll('[data-key]').length).toBe(3);
	});
}

describe('ExplorerTree（plan Task 8 Step 4）', () => {
	it('根默认展开：行渲染数量正确（根 + src + a.ts）', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		expect(container.querySelector('[data-key="rk:"]')).toBeTruthy();
		expect(container.querySelector('[data-key="rk:src"]')).toBeTruthy();
		expect(container.querySelector('[data-key="rk:a.ts"]')).toBeTruthy();
	});

	it('行 DOM 对齐 monaco 树结构（r8：.monaco-list-row/.monaco-tl-row/.explorer-item.monaco-icon-label）', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		expect(container.querySelector('.yuna-explorer')).toBeTruthy();
		const dirRow = container.querySelector('[data-key="rk:src"]') as HTMLElement;
		expect(dirRow.classList.contains('monaco-list-row')).toBe(true);
		expect(dirRow.querySelector('.monaco-tl-row')).toBeTruthy();
		expect(dirRow.querySelector('.monaco-tl-indent')).toBeTruthy();
		expect(dirRow.querySelector('.monaco-tl-twistie')?.classList.contains('collapsible')).toBe(true);
		expect(dirRow.querySelector('.monaco-tl-contents .explorer-item.monaco-icon-label .label-name')).toBeTruthy();
		const fileRow = container.querySelector('[data-key="rk:a.ts"] .monaco-tl-twistie') as HTMLElement;
		expect(fileRow.classList.contains('collapsible')).toBe(false);
	});

	it('单击行选中（aria-selected 置位）', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:a.ts"]')?.getAttribute('aria-selected')).toBe('true');
		});
	});

	it('单击文件行触发 onOpenFile（VS Code 单击打开语义）', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		expect(props.onOpenFile).toHaveBeenCalledWith('a.ts', 'rk');
	});

	it('单击目录行只 toggle 不打开', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:src"]') as HTMLElement);
		expect(props.onOpenFile).not.toHaveBeenCalled();
	});

	it('双击文件行触发 onOpenFile', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.doubleClick(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		expect(props.onOpenFile).toHaveBeenCalledWith('a.ts', 'rk', { pinned: true });
	});

	it('ref.beginCreate(file)：出现内联输入行', async () => {
		const ref = createRef<WorkspaceExplorerHandle>();
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} ref={ref} />);
		await waitForRootLoaded(container);
		act(() => {
			ref.current?.beginCreate('file');
		});
		expect(screen.getByTestId('explorer-inline-input')).toBeTruthy();
	});

	it('roots 空：渲染空态视图', () => {
		const props = makeProps({ shell: undefined, roots: [] });
		renderTree(<ExplorerTree {...props} />);
		expect(screen.getByRole('status')).toBeTruthy();
	});

	it('删除后焦点转移到下一兄弟行（B10.3）', async () => {
		const props = makeProps({
			shell: createMockShell({
				'': [
					{ name: 'src', isDirectory: true, rel: 'src' },
					{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
					{ name: 'b.ts', isDirectory: false, rel: 'b.ts' },
				],
			}),
			explorerActions: makeActions(),
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:b.ts"]')).toBeTruthy();
		});
		// 选中 a.ts 后 Delete 触发删除
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		// 焦点应落在下一兄弟 b.ts，而非被删行自身
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:b.ts"]')?.getAttribute('aria-selected')).toBe('true');
		});
		expect(container.querySelector('[data-key="rk:a.ts"]')?.getAttribute('aria-selected')).not.toBe('true');
		expect(props.explorerActions?.trashEntries).toHaveBeenCalledWith(['a.ts']);
	});

	it('删除末尾无兄弟：焦点转移到父目录行（B10.3）', async () => {
		const props = makeProps({
			shell: createMockShell({
				'': [{ name: 'src', isDirectory: true, rel: 'src' }],
				src: [{ name: 'b.ts', isDirectory: false, rel: 'src/b.ts' }],
			}),
			explorerActions: makeActions(),
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:src"]')).toBeTruthy();
		});
		// 展开 src 后选中唯一子项 b.ts
		fireEvent.click(container.querySelector('[data-key="rk:src"]') as HTMLElement);
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:src/b.ts"]')).toBeTruthy();
		});
		fireEvent.click(container.querySelector('[data-key="rk:src/b.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		// 无下一兄弟：焦点回退到父目录 src 行
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:src"]')?.getAttribute('aria-selected')).toBe('true');
		});
	});

	it('右键菜单点击「重命名...」：出现内联输入行且预填原名', async () => {
		const props = makeProps({ explorerActions: makeActions() });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		// 右键 a.ts 行打开菜单
		fireEvent.contextMenu(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		const renameItem = await screen.findByText('重命名...');
		fireEvent.mouseDown(renameItem);
		const input = await screen.findByTestId('explorer-inline-input');
		const field = input.querySelector('input') as HTMLInputElement;
		expect(field.value).toBe('a.ts');
	});

	it('右键菜单重命名：改名后按 Enter 提交到动作桥', async () => {
		const actions = makeActions();
		const props = makeProps({ explorerActions: actions });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.contextMenu(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.mouseDown(await screen.findByText('重命名...'));
		const field = (await screen.findByTestId('explorer-inline-input')).querySelector('input') as HTMLInputElement;
		fireEvent.change(field, { target: { value: 'b.ts' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		await waitFor(() => {
			expect(actions.rename).toHaveBeenCalledWith('a.ts', false, 'b.ts');
		});
	});

	it('重命名成功后：所在目录立即重拉（树即时反映新名，不等文件监听）', async () => {
		/** 可变目录表（重命名后目录内容变化） */
		const dirs: Record<string, MockEntry[]> = {
			'': [
				{ name: 'src', isDirectory: true, rel: 'src' },
				{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
			],
			src: [{ name: 'b.ts', isDirectory: false, rel: 'src/b.ts' }],
		};
		const shell = createMockShell(dirs);
		const props = makeProps({ shell, explorerActions: makeActions() });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		/** 重命名前的 listDir 调用次数 */
		const before = shell.invoke.mock.calls.filter((c) => c[0] === 'fs:listDir').length;
		fireEvent.contextMenu(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.mouseDown(await screen.findByText('重命名...'));
		const field = (await screen.findByTestId('explorer-inline-input')).querySelector('input') as HTMLInputElement;
		fireEvent.change(field, { target: { value: 'b.ts' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		await waitFor(() => {
			const after = shell.invoke.mock.calls.filter((c) => c[0] === 'fs:listDir').length;
			expect(after).toBeGreaterThan(before);
		});
	});

	it('多根树：参考根行右键重命名，内联输入行落在参考根那一行', async () => {
		const shell = createMultiRootShell({
			'main:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
			'ref:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
		});
		const mainActions = makeActions();
		const refActions = makeActions();
		const props = makeProps({
			shell,
			roots: [
				{ rootKey: 'main', label: 'proj', exists: true },
				{ rootKey: 'ref', label: 'refproj', exists: true },
			],
			explorerActions: mainActions,
			actionsByRoot: { main: mainActions, ref: refActions },
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => {
			expect(container.querySelector('[data-key="ref:a.ts"]')).toBeTruthy();
		});
		// 右键参考根下的 a.ts（与主根同名）→ 输入行必须落在参考根那一行
		fireEvent.contextMenu(container.querySelector('[data-key="ref:a.ts"]') as HTMLElement);
		fireEvent.mouseDown(await screen.findByText('重命名...'));
		const inline = await screen.findByTestId('explorer-inline-input');
		expect(inline.closest('[data-key="ref:a.ts"]')).toBeTruthy();
		expect(inline.closest('[data-key="main:a.ts"]')).toBeNull();
	});

	it('多根树：参考根重命名提交到参考根动作桥', async () => {
		const shell = createMultiRootShell({
			'main:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
			'ref:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
		});
		const mainActions = makeActions();
		const refActions = makeActions();
		const props = makeProps({
			shell,
			roots: [
				{ rootKey: 'main', label: 'proj', exists: true },
				{ rootKey: 'ref', label: 'refproj', exists: true },
			],
			explorerActions: mainActions,
			actionsByRoot: { main: mainActions, ref: refActions },
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => {
			expect(container.querySelector('[data-key="ref:a.ts"]')).toBeTruthy();
		});
		fireEvent.contextMenu(container.querySelector('[data-key="ref:a.ts"]') as HTMLElement);
		fireEvent.mouseDown(await screen.findByText('重命名...'));
		const field = (await screen.findByTestId('explorer-inline-input')).querySelector('input') as HTMLInputElement;
		fireEvent.change(field, { target: { value: 'b.ts' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		await waitFor(() => {
			expect(refActions.rename).toHaveBeenCalledWith('a.ts', false, 'b.ts');
		});
		expect(mainActions.rename).not.toHaveBeenCalled();
	});

	it('ref.refresh：重拉已加载目录露出新增文件（B10.2）', async () => {
		/** 可变目录表（渲染后模拟磁盘新增） */
		const dirs: Record<string, MockEntry[]> = {
			'': [
				{ name: 'src', isDirectory: true, rel: 'src' },
				{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
			],
			src: [{ name: 'b.ts', isDirectory: false, rel: 'src/b.ts' }],
		};
		const ref = createRef<WorkspaceExplorerHandle>();
		const props = makeProps({ shell: createMockShell(dirs) });
		const { container } = renderTree(<ExplorerTree {...props} ref={ref} />);
		await waitForRootLoaded(container);
		// 磁盘新增 late.txt 后手动刷新
		dirs[''] = [
			{ name: 'src', isDirectory: true, rel: 'src' },
			{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
			{ name: 'late.txt', isDirectory: false, rel: 'late.txt' },
		];
		act(() => {
			ref.current?.refresh();
		});
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:late.txt"]')).toBeTruthy();
		});
	});

	it('「编辑器打开（内置）」走树内打开链路，「系统默认程序」走 shell 默认程序动作', async () => {
		const actions = makeActions();
		const onOpenFile = jest.fn();
		const props = makeProps({ explorerActions: actions, onOpenFile });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.contextMenu(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.mouseDown(await screen.findByText('编辑器打开（内置）'));
		expect(onOpenFile).toHaveBeenCalledWith('a.ts', 'rk');
		expect(actions.openWithDefault).not.toHaveBeenCalled();
		fireEvent.contextMenu(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.mouseDown(await screen.findByText('系统默认程序'));
		expect(actions.openWithDefault).toHaveBeenCalledWith('a.ts');
	});

	it('剪切粘贴全部成功：清空共享剪贴板', async () => {
		const setClipboard = jest.fn();
		const pasteEntries = jest.fn().mockResolvedValue({ ok: true, moved: ['a.ts'], copied: [], failed: [] });
		const props = makeProps({
			explorerActions: makeActions({ pasteEntries }),
			clipboard: { mode: 'cut', items: [{ rel: 'a.ts', isDir: false }], rootKey: 'rk' },
			setClipboard,
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'v', ctrlKey: true });
		await waitFor(() => expect(pasteEntries).toHaveBeenCalled());
		await waitFor(() => expect(setClipboard).toHaveBeenCalledWith(null));
	});

	it('剪切粘贴失败：保留剪贴板并提示未完成数量', async () => {
		const setClipboard = jest.fn();
		const notifyError = jest.fn();
		const pasteEntries = jest.fn().mockResolvedValue({ ok: false, moved: [], copied: [], failed: ['a.ts'] });
		const props = makeProps({
			explorerActions: makeActions({ pasteEntries }),
			clipboard: { mode: 'cut', items: [{ rel: 'a.ts', isDir: false }], rootKey: 'rk' },
			setClipboard,
			notifyError,
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'v', ctrlKey: true });
		await waitFor(() => expect(notifyError).toHaveBeenCalledWith('移动失败，1 项未完成。'));
		expect(setClipboard).not.toHaveBeenCalled();
	});

	it('Esc 取消剪切：清空共享剪贴板，不清空过滤/不进入内联取消', async () => {
		const setClipboard = jest.fn();
		const props = makeProps({
			clipboard: { mode: 'cut', items: [{ rel: 'a.ts', isDir: false }], rootKey: 'rk' },
			setClipboard,
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Escape' });
		expect(setClipboard).toHaveBeenCalledWith(null);
	});

	it('Esc 取消剪切：提供 onCancelCut 时优先调用上层回调', async () => {
		const setClipboard = jest.fn();
		const onCancelCut = jest.fn();
		const props = makeProps({
			clipboard: { mode: 'cut', items: [{ rel: 'a.ts', isDir: false }], rootKey: 'rk' },
			setClipboard,
			onCancelCut,
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Escape' });
		expect(onCancelCut).toHaveBeenCalledTimes(1);
		expect(setClipboard).not.toHaveBeenCalled();
	});

	it('跨窗口仓内拖拽：模块载荷缺失时从 dataTransfer 解析并移动', async () => {
		// 模拟目标窗口无模块在途载荷（拖拽源来自其他窗口）
		setExplorerDragPayload(null);
		const moveEntries = jest.fn().mockResolvedValue(true);
		const payloadText = JSON.stringify({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
		/** 合成 dataTransfer（仅提供拖拽载荷 MIME 文本） */
		const dataTransfer = {
			types: [EXPLORER_DRAG_MIME],
			files: [],
			effectAllowed: 'uninitialized',
			dropEffect: 'uninitialized',
			setData: jest.fn(),
			getData: (type: string) => (type === EXPLORER_DRAG_MIME ? payloadText : ''),
		};
		const props = makeProps({
			explorerActions: makeActions({ moveEntries }),
			settings: { confirmDelete: false, findMode: 'filter', confirmDragAndDrop: false },
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.drop(container.querySelector('[data-key="rk:src"]') as HTMLElement, {
			dataTransfer: dataTransfer as unknown as DataTransfer,
		});
		await waitFor(() => expect(moveEntries).toHaveBeenCalledWith('src', [{ rel: 'a.ts', isDir: false }]));
	});

	it('主根行不可拖拽，参考根行可拖拽重排（TD-020）', async () => {
		const shell = createMultiRootShell({
			'main:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
			'ref:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
		});
		const mainActions = makeActions();
		const refActions = makeActions();
		const props = makeProps({
			shell,
			roots: [
				{ rootKey: 'main', label: 'proj', exists: true },
				{ rootKey: 'ref', label: 'refproj', exists: true },
			],
			explorerActions: mainActions,
			actionsByRoot: { main: mainActions, ref: refActions },
			settings: { confirmDelete: false, findMode: 'filter', enableDragAndDrop: true },
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => {
			expect(container.querySelector('[data-key="ref:a.ts"]')).toBeTruthy();
		});
		expect(container.querySelector('[data-key="main:"]')?.getAttribute('draggable')).toBe('false');
		expect(container.querySelector('[data-key="ref:"]')?.getAttribute('draggable')).toBe('true');
	});

	it('根行 Ctrl+C/Ctrl+X 不写入剪贴板（工作区根不可复制/剪切）', async () => {
		const setClipboard = jest.fn();
		const props = makeProps({ setClipboard });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		const rootRow = container.querySelector('[data-key="rk:"]') as HTMLElement;
		fireEvent.click(rootRow);
		await waitFor(() => expect(rootRow.getAttribute('aria-selected')).toBe('true'));
		const tree = container.querySelector('[data-testid="explorer-tree"]') as HTMLElement;
		fireEvent.keyDown(tree, { key: 'c', ctrlKey: true });
		fireEvent.keyDown(tree, { key: 'x', ctrlKey: true });
		expect(setClipboard).not.toHaveBeenCalled();
	});
});
