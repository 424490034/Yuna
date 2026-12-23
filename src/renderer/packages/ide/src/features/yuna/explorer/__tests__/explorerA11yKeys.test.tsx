/**
 * 树无障碍与键位测试 — tree/treeitem aria、压缩链段 aria、失联徽标、编辑态淡化类、Space/Enter/Ctrl+A/PageDown/F3/Esc。
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef, type ReactElement } from 'react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ExplorerTree } from '../../../../../../agent-chat/src/explorer/ExplorerTree';
import type { ExplorerTreeProps, WorkspaceExplorerHandle } from '../../../../../../agent-chat/src/explorer/types';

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

/** 构造 mock shell */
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

/** 基础 props */
function makeProps(over: Partial<ExplorerTreeProps> = {}): ExplorerTreeProps {
	return {
		shell: createMockShell({
			'': [
				{ name: 'a', isDirectory: true, rel: 'a' },
				{ name: 'x.ts', isDirectory: false, rel: 'x.ts' },
				{ name: 'y.ts', isDirectory: false, rel: 'y.ts' },
			],
			a: [{ name: 'b', isDirectory: true, rel: 'a/b' }],
			'a/b': [{ name: 'c.ts', isDirectory: false, rel: 'a/b/c.ts' }],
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
		settings: { confirmDelete: false, findMode: 'filter', compactFolders: true },
		...over,
	};
}

/** 包 I18nProvider 渲染 */
function renderTree(ui: ReactElement) {
	return render(<I18nProvider>{ui}</I18nProvider>);
}

describe('树无障碍与键位', () => {
	it('树容器 role=tree 带本地化 aria-label，行 role=treeitem 带名称与层级', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:x.ts"]')).toBeTruthy());
		const tree = container.querySelector('[data-testid="explorer-tree"]') as HTMLElement;
		expect(tree.getAttribute('role')).toBe('tree');
		expect(tree.getAttribute('aria-label')).toBe('文件资源管理器');
		const rootRow = container.querySelector('[data-key="rk:"]') as HTMLElement;
		expect(rootRow.getAttribute('role')).toBe('treeitem');
		expect(rootRow.getAttribute('aria-level')).toBe('1');
		const fileRow = container.querySelector('[data-key="rk:x.ts"]') as HTMLElement;
		expect(fileRow.getAttribute('aria-label')).toBe('x.ts');
		expect(fileRow.getAttribute('aria-level')).toBe('2');
	});

	it('压缩链段带「段名, 压缩, 完整路径」无障碍文案', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:a"]')).toBeTruthy());
		// 展开 a 触发其目录加载，单链压缩行（a/b）随即出现
		fireEvent.click(container.querySelector('[data-key="rk:a"]') as HTMLElement);
		await waitFor(() => expect(container.querySelector('[data-key="rk:a/b"]')).toBeTruthy());
		expect(container.querySelector('[data-key="rk:a/b"]')?.getAttribute('aria-label')).toBe('a/b');
		expect(container.querySelector('[data-key="rk:a/b"] [aria-label="b, 压缩, a/b"]')).toBeTruthy();
	});

	it('失联根行展示红色「!」徽标（无法解析工作区文件夹）', async () => {
		const props = makeProps({
			roots: [{ rootKey: 'rk', label: 'proj', exists: false }],
			shell: createMockShell({}),
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:"]')).toBeTruthy());
		const badge = container.querySelector('[data-key="rk:"] [data-explorer-missing]');
		expect(badge).toBeTruthy();
		expect(badge?.getAttribute('title')).toBe('无法解析工作区文件夹');
	});

	it('内联编辑期间树容器加淡化类，结束移除', async () => {
		const ref = createRef<WorkspaceExplorerHandle>();
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} ref={ref} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:x.ts"]')).toBeTruthy());
		const tree = container.querySelector('[data-testid="explorer-tree"]') as HTMLElement;
		act(() => {
			ref.current?.beginCreate('file');
		});
		expect(tree.classList.contains('yuna-explorer-editing')).toBe(true);
		fireEvent.keyDown(screen.getByTestId('explorer-inline-input').querySelector('input') as HTMLElement, { key: 'Escape' });
		await waitFor(() => expect(tree.classList.contains('yuna-explorer-editing')).toBe(false));
	});

	it('Space 预览打开文件（调用打开且焦点留在树容器）', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:x.ts"]')).toBeTruthy());
		const tree = container.querySelector('[data-testid="explorer-tree"]') as HTMLElement;
		fireEvent.click(container.querySelector('[data-key="rk:x.ts"]') as HTMLElement);
		fireEvent.keyDown(tree, { key: ' ' });
		expect(props.onOpenFile).toHaveBeenCalledWith('x.ts', 'rk');
		await waitFor(() => expect(document.activeElement).toBe(tree));
	});

	it('Enter 打开文件', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:x.ts"]')).toBeTruthy());
		fireEvent.click(container.querySelector('[data-key="rk:x.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Enter' });
		expect(props.onOpenFile).toHaveBeenCalledWith('x.ts', 'rk');
	});

	it('Ctrl+A 全选可见行，Ctrl+Shift+Enter 切换当前行多选，Esc 清空选择', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:x.ts"]')).toBeTruthy());
		const tree = container.querySelector('[data-testid="explorer-tree"]') as HTMLElement;
		fireEvent.click(container.querySelector('[data-key="rk:x.ts"]') as HTMLElement);
		fireEvent.keyDown(tree, { key: 'a', ctrlKey: true });
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:"]')?.getAttribute('aria-selected')).toBe('true');
			expect(container.querySelector('[data-key="rk:y.ts"]')?.getAttribute('aria-selected')).toBe('true');
		});
		fireEvent.keyDown(tree, { key: 'Enter', ctrlKey: true, shiftKey: true });
		await waitFor(() => expect(container.querySelector('[data-key="rk:x.ts"]')?.getAttribute('aria-selected')).toBe('false'));
		fireEvent.keyDown(tree, { key: 'Escape' });
		await waitFor(() => {
			expect(container.querySelector('[data-key="rk:"]')?.getAttribute('aria-selected')).toBe('false');
			expect(container.querySelector('[data-key="rk:y.ts"]')?.getAttribute('aria-selected')).toBe('false');
		});
	});

	it('PageDown 翻页移动焦点到末行', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:y.ts"]')).toBeTruthy());
		const tree = container.querySelector('[data-testid="explorer-tree"]') as HTMLElement;
		// ctrl 点击根行只改选择，不折叠根
		fireEvent.click(container.querySelector('[data-key="rk:"]') as HTMLElement, { ctrlKey: true });
		fireEvent.keyDown(tree, { key: 'PageDown' });
		await waitFor(() => expect(container.querySelector('[data-key="rk:y.ts"]')?.getAttribute('aria-selected')).toBe('true'));
	});

	it('F3 与 Ctrl+Alt+F 打开查找框（保留 Ctrl+F 通道）', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="rk:x.ts"]')).toBeTruthy());
		const tree = container.querySelector('[data-testid="explorer-tree"]') as HTMLElement;
		fireEvent.keyDown(tree, { key: 'F3' });
		expect(await screen.findByPlaceholderText('过滤文件名')).toBeTruthy();
		fireEvent.keyDown(tree, { key: 'Escape' });
		await waitFor(() => expect(screen.queryByPlaceholderText('过滤文件名')).toBeNull());
		fireEvent.keyDown(tree, { key: 'f', ctrlKey: true, altKey: true });
		expect(await screen.findByPlaceholderText('过滤文件名')).toBeTruthy();
	});
});
