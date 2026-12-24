/**
 * 删除确认流程测试 — 类型文案 / 回收站与永久删除 detail / 不再询问 / loading / 前置警告。
 * 弹窗挂载到窗口根容器 #root，测试内自建并在结束后移除。
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ExplorerTree } from '../../../../../../agent-chat/src/explorer/ExplorerTree';
import type { ExplorerTreeProps, WorkspaceExplorerActions } from '../../../../../../agent-chat/src/explorer/types';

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

/** 构造动作桥桩 */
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

/** 基础 props（删除确认开启） */
function makeProps(over: Partial<ExplorerTreeProps> = {}): ExplorerTreeProps {
	return {
		shell: createMockShell({
			'': [
				{ name: 'src', isDirectory: true, rel: 'src' },
				{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
				{ name: 'b.ts', isDirectory: false, rel: 'b.ts' },
			],
			src: [{ name: 'c.ts', isDirectory: false, rel: 'src/c.ts' }],
		}),
		roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
		pathStatus: {},
		selectedRel: '',
		fsEpoch: 0,
		onOpenFile: jest.fn(),
		explorerActions: makeActions(),
		clipboard: null,
		setClipboard: jest.fn(),
		onFindInFolder: jest.fn(),
		settings: { confirmDelete: true, findMode: 'filter' },
		...over,
	};
}

/** 包 I18nProvider 渲染 */
function renderTree(ui: ReactElement) {
	return render(<I18nProvider>{ui}</I18nProvider>);
}

/** 等待根目录加载完成 */
async function waitForRootLoaded(container: HTMLElement) {
	await waitFor(() => {
		expect(container.querySelectorAll('[data-key]').length).toBeGreaterThanOrEqual(4);
	});
}

/** 点击弹窗底部按钮（按按钮文本匹配，忽略 antd 在两个中文字符间插入的空格） */
function clickFooterButton(label: string) {
	const buttons = Array.from(document.querySelectorAll('.ant-modal-footer button'));
	const target = buttons.find((button) => (button.textContent ?? '').replace(/\s+/g, '').includes(label));
	if (!target) {
		throw new Error(`footer button not found: ${label}`);
	}
	fireEvent.click(target);
}

describe('删除确认流程', () => {
	/** 弹窗挂载容器 */
	let rootEl: HTMLDivElement;
	beforeEach(() => {
		rootEl = document.createElement('div');
		rootEl.id = 'root';
		document.body.appendChild(rootEl);
	});
	afterEach(() => {
		// 先卸载组件再移除根容器，避免弹窗卸载时找不到挂载点
		cleanup();
		rootEl.remove();
	});

	it('单文件：文案含文件名，detail 提示可从回收站恢复', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		expect(await screen.findByText('确定删除 a.ts？')).toBeTruthy();
		expect(screen.getByText('可从回收站恢复')).toBeTruthy();
	});

	it('单文件夹：文案提示删除目录及其内容', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:src"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		expect(await screen.findByText('确定删除 src 及其内容？')).toBeTruthy();
	});

	it('多文件：文案含数量', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.click(container.querySelector('[data-key="rk:b.ts"]') as HTMLElement, { ctrlKey: true });
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		expect(await screen.findByText('确定删除 2 个文件？')).toBeTruthy();
	});

	it('永久删除：菜单 Alt 切换后 detail 提示不可恢复', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.contextMenu(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(window, { key: 'Alt', altKey: true });
		const permanentItem = await screen.findByText('永久删除');
		fireEvent.mouseDown(permanentItem);
		expect(await screen.findByText('不可恢复')).toBeTruthy();
	});

	it('不再询问：提供写回回调时展示复选框，确认后回调并执行删除', async () => {
		const onDontAskDelete = jest.fn();
		const actions = makeActions();
		const props = makeProps({ explorerActions: actions, onDontAskDelete });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		const checkbox = await screen.findByText('不再询问');
		expect(checkbox).toBeTruthy();
		fireEvent.click(screen.getByRole('checkbox'));
		clickFooterButton('删除');
		await waitFor(() => expect(onDontAskDelete).toHaveBeenCalledTimes(1));
		await waitFor(() => expect(actions.trashEntries).toHaveBeenCalledWith(['a.ts']));
	});

	it('未提供写回回调时不展示「不再询问」', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		expect(await screen.findByText('确定删除 a.ts？')).toBeTruthy();
		expect(screen.queryByText('不再询问')).toBeNull();
	});

	it('执行期 loading：确认按钮展示删除中并阻止重复提交', async () => {
		/** 挂起删除解析器 */
		let resolveTrash: ((value: boolean) => void) | undefined;
		const trashEntries = jest.fn(
			() =>
				new Promise<boolean>((resolve) => {
					resolveTrash = resolve;
				}),
		);
		const props = makeProps({ explorerActions: makeActions({ trashEntries }) });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		expect(await screen.findByText('确定删除 a.ts？')).toBeTruthy();
		clickFooterButton('删除');
		expect(await screen.findByText('删除中…')).toBeTruthy();
		expect(trashEntries).toHaveBeenCalledTimes(1);
		resolveTrash?.(true);
		await waitFor(() => expect(screen.queryByText('删除中…')).toBeNull());
	});

	it('未保存警告：目标含未保存文件时先提示，继续后进入删除确认', async () => {
		const props = makeProps({ isRowDirty: (row) => row.node.rel === 'a.ts' });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		expect(await screen.findByText('有未保存修改')).toBeTruthy();
		clickFooterButton('继续');
		expect(await screen.findByText('确定删除 a.ts？')).toBeTruthy();
	});

	it('只读警告：目标只读时仅保留取消按钮且不执行删除', async () => {
		const actions = makeActions();
		const props = makeProps({ explorerActions: actions, isReadonlyRow: () => true });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		expect(await screen.findByText('目标为只读，无法执行。')).toBeTruthy();
		const footerButtons = Array.from(document.querySelectorAll('.ant-modal-footer button'));
		const okButton = footerButtons.find((button) => (button.textContent ?? '').includes('确认'));
		expect((okButton as HTMLButtonElement | undefined)?.style.display).toBe('none');
		clickFooterButton('取消');
		await waitFor(() => expect(actions.trashEntries).not.toHaveBeenCalled());
	});
});
