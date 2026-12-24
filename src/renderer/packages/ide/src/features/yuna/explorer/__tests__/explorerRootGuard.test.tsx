/**
 * 根行保护测试 — 根行不可删除 / 不可重命名（键盘、右键菜单、内联编辑入口）。
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

/** 基础 props */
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
		explorerActions: makeActions(),
		clipboard: null,
		setClipboard: jest.fn(),
		onFindInFolder: jest.fn(),
		settings: { confirmDelete: false, findMode: 'filter' },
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
		expect(container.querySelector('[data-key="rk:a.ts"]')).toBeTruthy();
	});
}

describe('根行保护', () => {
	it('根行右键菜单不出现重命名与删除', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.contextMenu(container.querySelector('[data-key="rk:"]') as HTMLElement);
		// 菜单已渲染（含新建项），但无重命名/删除
		expect(await screen.findByText('新建文件...')).toBeTruthy();
		expect(screen.queryByText('重命名...')).toBeNull();
		expect(screen.queryByText('删除')).toBeNull();
	});

	it('根行 F2 不进入内联重命名', async () => {
		const props = makeProps();
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'F2' });
		expect(screen.queryByTestId('explorer-inline-input')).toBeNull();
	});

	it('根行 Delete 不触发删除', async () => {
		const actions = makeActions();
		const props = makeProps({ explorerActions: actions });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		fireEvent.click(container.querySelector('[data-key="rk:"]') as HTMLElement);
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		await waitFor(() => expect(actions.trashEntries).not.toHaveBeenCalled());
	});

	it('根行与文件混合选中时只删除文件', async () => {
		const actions = makeActions();
		const props = makeProps({ explorerActions: actions });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitForRootLoaded(container);
		// ctrl 点击仅改变选择，不触发展开/折叠
		fireEvent.click(container.querySelector('[data-key="rk:"]') as HTMLElement, { ctrlKey: true });
		fireEvent.click(container.querySelector('[data-key="rk:a.ts"]') as HTMLElement, { ctrlKey: true });
		fireEvent.keyDown(container.querySelector('[data-testid="explorer-tree"]') as HTMLElement, { key: 'Delete' });
		await waitFor(() => expect(actions.trashEntries).toHaveBeenCalledWith(['a.ts']));
	});
});
