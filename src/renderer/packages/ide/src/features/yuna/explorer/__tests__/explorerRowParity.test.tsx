/**
 * ExplorerTree 行级能力 RTL 测试 — 软链接徽标 / 只读锁 / 大目录加载中 spinner。
 * 虚拟滚动在 jsdom 无布局尺寸，mock @tanstack/react-virtual 全量产出虚拟项。
 */

import { act, fireEvent, render, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n/I18nContext';
import { ExplorerTree } from '../../../../../../agent-chat/src/explorer/ExplorerTree';
import type { ExplorerTreeProps } from '../../../../../../agent-chat/src/explorer/types';

// 虚拟滚动桩：jsdom 无布局尺寸，按 count 全量渲染（行高 22）
jest.mock('@tanstack/react-virtual', () => ({
	useVirtualizer: (opts: { count: number }) => ({
		getTotalSize: () => opts.count * 22,
		getVirtualItems: () => Array.from({ length: opts.count }, (_, i) => ({ index: i, start: i * 22, size: 22 })),
		scrollToIndex: jest.fn(),
	}),
}));

/** 目录条目便捷类型 */
type MockEntry = { name: string; isDirectory: boolean; rel: string; symlink?: boolean };

/** 构造按根解析的 mock shell（invoke 依据 rootKey + rel 取目录数据） */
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

/** 基础 props */
function makeProps(over: Partial<ExplorerTreeProps> = {}): ExplorerTreeProps {
	return {
		shell: createMultiRootShell({
			'main:': [
				{ name: 'src', isDirectory: true, rel: 'src' },
				{ name: 'a.ts', isDirectory: false, rel: 'a.ts' },
			],
			'main:src': [{ name: 'b.ts', isDirectory: false, rel: 'src/b.ts' }],
		}),
		roots: [{ rootKey: 'main', label: 'proj', exists: true }],
		pathStatus: {},
		selectedRel: '',
		fsEpoch: 0,
		onOpenFile: jest.fn(),
		explorerActions: null,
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

describe('ExplorerTree 行级能力', () => {
	it('软链接条目不区分目录/文件都渲染链接徽标', async () => {
		const props = makeProps({
			shell: createMultiRootShell({
				'main:': [
					{ name: 'link-dir', isDirectory: true, rel: 'link-dir', symlink: true },
					{ name: 'link-file', isDirectory: false, rel: 'link-file', symlink: true },
					{ name: 'plain.ts', isDirectory: false, rel: 'plain.ts' },
				],
			}),
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="main:link-dir"]')).toBeTruthy());
		expect(container.querySelector('[data-key="main:link-dir"] [data-explorer-symlink]')).toBeTruthy();
		expect(container.querySelector('[data-key="main:link-file"] [data-explorer-symlink]')).toBeTruthy();
		expect(container.querySelector('[data-key="main:plain.ts"] [data-explorer-symlink]')).toBeNull();
		expect(container.querySelector('[data-key="main:link-dir"] [data-explorer-symlink]')?.getAttribute('title')).toBe('符号链接');
	});

	it('参考根不可编辑时显示只读锁，主根不显示', async () => {
		const props = makeProps({
			roots: [
				{ rootKey: 'main', label: 'proj', exists: true },
				{ rootKey: 'ref', label: 'ref-proj', exists: true },
			],
			shell: createMultiRootShell({
				'main:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
				'ref:': [{ name: 'r.md', isDirectory: false, rel: 'r.md' }],
			}),
			referenceRootsEditable: false,
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="ref:r.md"]')).toBeTruthy());
		expect(container.querySelector('[data-key="main:"] [data-explorer-readonly]')).toBeNull();
		expect(container.querySelector('[data-key="main:a.ts"] [data-explorer-readonly]')).toBeNull();
		expect(container.querySelector('[data-key="ref:"] [data-explorer-readonly]')).toBeTruthy();
		expect(container.querySelector('[data-key="ref:r.md"] [data-explorer-readonly]')?.getAttribute('title')).toBe('只读');
	});

	it('参考根可编辑时不显示只读锁', async () => {
		const props = makeProps({
			roots: [
				{ rootKey: 'main', label: 'proj', exists: true },
				{ rootKey: 'ref', label: 'ref-proj', exists: true },
			],
			shell: createMultiRootShell({
				'main:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
				'ref:': [{ name: 'r.md', isDirectory: false, rel: 'r.md' }],
			}),
			referenceRootsEditable: true,
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="ref:r.md"]')).toBeTruthy());
		expect(container.querySelector('[data-key="ref:"] [data-explorer-readonly]')).toBeNull();
		expect(container.querySelector('[data-key="ref:r.md"] [data-explorer-readonly]')).toBeNull();
	});

	it('未接线 referenceRootsEditable 时不置只读锁', async () => {
		const props = makeProps({
			roots: [
				{ rootKey: 'main', label: 'proj', exists: true },
				{ rootKey: 'ref', label: 'ref-proj', exists: true },
			],
			shell: createMultiRootShell({
				'main:': [{ name: 'a.ts', isDirectory: false, rel: 'a.ts' }],
				'ref:': [{ name: 'r.md', isDirectory: false, rel: 'r.md' }],
			}),
		});
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="ref:r.md"]')).toBeTruthy());
		expect(container.querySelector('[data-key="ref:"] [data-explorer-readonly]')).toBeNull();
		expect(container.querySelector('[data-key="ref:r.md"] [data-explorer-readonly]')).toBeNull();
	});

	it('展开未加载目录显示行内加载中，加载完成后消失', async () => {
		/** 目录加载延迟解析器 */
		let resolveSrc: ((value: unknown) => void) | undefined;
		/** src 目录的挂起 Promise */
		const srcPromise = new Promise<unknown>((resolve) => {
			resolveSrc = resolve;
		});
		/** 按 key 返回数据或挂起 Promise */
		const invoke = jest.fn((channel: string, rel: string) => {
			if (channel !== 'fs:listDir') {
				return Promise.resolve(undefined);
			}
			if (rel === 'src') {
				return srcPromise;
			}
			return Promise.resolve({ entries: [{ name: 'src', isDirectory: true, rel: 'src' }], truncated: false, total: 1 });
		});
		const props = makeProps({ shell: { invoke } as unknown as NonNullable<Window['yunaShell']> });
		const { container } = renderTree(<ExplorerTree {...props} />);
		await waitFor(() => expect(container.querySelector('[data-key="main:src"]')).toBeTruthy());
		const srcRow = container.querySelector('[data-key="main:src"]') as HTMLElement;
		fireEvent.click(srcRow.querySelector('.monaco-tl-twistie') as HTMLElement);
		await waitFor(() => expect(srcRow.querySelector('[data-explorer-loading]')).toBeTruthy());
		await act(async () => {
			resolveSrc?.({ entries: [{ name: 'b.ts', isDirectory: false, rel: 'src/b.ts' }], truncated: false, total: 1 });
			await Promise.resolve();
		});
		await waitFor(() => expect(container.querySelector('[data-key="main:src"] [data-explorer-loading]')).toBeNull());
	});
});
