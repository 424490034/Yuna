/**
 * ExplorerTree RTL 测试 — 行渲染数量/单击选中/双击打开/内联新建/空态（plan Task 8 Step 4）。
 * 虚拟滚动在 jsdom 无布局尺寸，mock @tanstack/react-virtual 全量产出虚拟项。
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef, type ReactElement } from 'react';
import { I18nProvider } from '../../i18n/I18nContext';
import { ExplorerTree } from '../ExplorerTree';
import type { ExplorerTreeProps, WorkspaceExplorerActions, WorkspaceExplorerHandle } from '../types';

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
});
