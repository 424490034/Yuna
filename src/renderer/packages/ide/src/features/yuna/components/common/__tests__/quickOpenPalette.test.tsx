/**
 * quickOpenPalette 测试：符号搜索单飞——连续输入只采纳最后一次结果。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import { MAX_COMMAND_ROWS, QuickOpenPalette, type FileSearchResult } from '../quickOpenPalette';

// info 图标模块经 react-dom/server 渲染，jsdom 下会留下 MessagePort 句柄：测试内替换为轻量占位
jest.mock('../../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
}));

/** 翻译桩（返回 key 本身） */
const t = ((key: string) => key) as TFunction;

type SymbolHit = { name: string; path: string; line: number; kind: string };

/** 一次符号搜索记录（手动控制完成时机） */
type PendingSearch = { query: string; resolve: (hits: SymbolHit[]) => void };

describe('QuickOpenPalette 符号搜索单飞', () => {
	beforeAll(() => {
		// info jsdom 未实现 scrollIntoView，选中项滚动逻辑需要占位
		Element.prototype.scrollIntoView = jest.fn();
	});

	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.clearAllTimers();
		jest.useRealTimers();
	});

	it('连续输入只采纳最后一次符号搜索结果，旧结果不回填', async () => {
		const pending: PendingSearch[] = [];
		const searchWorkspaceSymbols = jest.fn(
			(query: string) =>
				new Promise<SymbolHit[]>((resolve) => {
					pending.push({ query, resolve });
				}),
		);
		render(
			<QuickOpenPalette
				open
				onClose={jest.fn()}
				workspaceOpen
				workspaceFiles={[]}
				recentFilePaths={[]}
				homeRecentFolders={[]}
				activeFilePath=""
				onOpenFile={jest.fn()}
				onOpenWorkspaceFolder={jest.fn()}
				onOpenWorkspacePicker={jest.fn()}
				onOpenSettings={jest.fn()}
				onFocusSearchSidebar={jest.fn()}
				onGoToLine={jest.fn()}
				searchWorkspaceSymbols={searchWorkspaceSymbols}
				t={t}
			/>,
		);
		const input = screen.getByRole('textbox');

		fireEvent.change(input, { target: { value: '@foo' } });
		act(() => {
			jest.advanceTimersByTime(220);
		});
		expect(searchWorkspaceSymbols).toHaveBeenCalledTimes(1);
		expect(searchWorkspaceSymbols).toHaveBeenCalledWith('foo');

		// info 第一次请求未完成即切换输入：旧请求被 abort，序号作废
		fireEvent.change(input, { target: { value: '@bar' } });
		act(() => {
			jest.advanceTimersByTime(220);
		});
		expect(searchWorkspaceSymbols).toHaveBeenCalledTimes(2);
		expect(searchWorkspaceSymbols).toHaveBeenLastCalledWith('bar');

		// info 旧结果迟到：不得回填
		await act(async () => {
			pending[0]?.resolve([{ name: 'staleSymbol', path: 'stale.ts', line: 1, kind: 'function' }]);
			await Promise.resolve();
		});
		expect(screen.queryByText('staleSymbol')).toBeNull();

		// info 新结果正常展示
		await act(async () => {
			pending[1]?.resolve([{ name: 'freshSymbol', path: 'fresh.ts', line: 2, kind: 'function' }]);
			await Promise.resolve();
		});
		expect(screen.getByText('freshSymbol')).toBeTruthy();
	});
});

describe('QuickOpenPalette 组合输入与有界渲染', () => {
	beforeAll(() => {
		Element.prototype.scrollIntoView = jest.fn();
	});

	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.clearAllTimers();
		jest.useRealTimers();
	});

	/** 渲染基础面板（文件模式） */
	function renderPalette(overrides: Partial<Parameters<typeof QuickOpenPalette>[0]> = {}) {
		return render(
			<QuickOpenPalette
				open
				onClose={jest.fn()}
				workspaceOpen
				workspaceFiles={['src/app.ts']}
				recentFilePaths={[]}
				homeRecentFolders={[]}
				activeFilePath="src/app.ts"
				onOpenFile={jest.fn()}
				onOpenWorkspaceFolder={jest.fn()}
				onOpenWorkspacePicker={jest.fn()}
				onOpenSettings={jest.fn()}
				onFocusSearchSidebar={jest.fn()}
				onGoToLine={jest.fn()}
				t={t}
				{...overrides}
			/>,
		);
	}

	it('组合输入中的 Enter 不打开文件，组合结束后的 Enter 正常打开', () => {
		const onOpenFile = jest.fn();
		renderPalette({ onOpenFile });
		const input = screen.getByRole('textbox');
		fireEvent.change(input, { target: { value: 'app' } });

		fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
		expect(onOpenFile).not.toHaveBeenCalled();

		const legacyComposing = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true });
		Object.defineProperty(legacyComposing, 'keyCode', { value: 229 });
		input.dispatchEvent(legacyComposing);
		expect(onOpenFile).not.toHaveBeenCalled();

		fireEvent.keyDown(input, { key: 'Enter' });
		expect(onOpenFile).toHaveBeenCalledWith('src/app.ts');
	});

	it('组合输入中的方向键与 Esc 不移动选中、不关闭面板', () => {
		const onClose = jest.fn();
		renderPalette({ onClose });
		const input = screen.getByRole('textbox');
		fireEvent.change(input, { target: { value: 'app' } });

		fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true });
		fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
		expect(onClose).not.toHaveBeenCalled();
		// info 组合结束后 Esc 正常关闭
		fireEvent.keyDown(input, { key: 'Escape' });
		expect(onClose).toHaveBeenCalledTimes(1);
	});

	it('命令模式下行数有界，超出部分不渲染到 DOM', async () => {
		const listExtensionCommands = jest.fn(async () =>
			Array.from({ length: MAX_COMMAND_ROWS + 300 }, (_, i) => ({
				id: `ext.cmd.${i}`,
				title: `扩展命令 ${i}`,
				extensionId: 'ext',
			})),
		);
		renderPalette({ listExtensionCommands, initialQuery: '>' });

		await act(async () => {
			await Promise.resolve();
		});
		const optionCount = screen.getAllByRole('option').length;
		// info 7 个内置动作 + 有界命令行数
		expect(optionCount).toBeLessThanOrEqual(MAX_COMMAND_ROWS + 8);
		expect(optionCount).toBeGreaterThan(MAX_COMMAND_ROWS);
	});

	it('文件搜索单飞：旧请求迟到结果不回填', async () => {
		const pending: { query: string; resolve: (result: FileSearchResult) => void }[] = [];
		const searchFiles = jest.fn(
			(query: string) =>
				new Promise<FileSearchResult>((resolve) => {
					pending.push({ query, resolve });
				}),
		);
		renderPalette({ searchFiles });
		const input = screen.getByRole('textbox');

		fireEvent.change(input, { target: { value: 'foo' } });
		act(() => {
			jest.advanceTimersByTime(130);
		});
		expect(searchFiles).toHaveBeenCalledTimes(1);

		fireEvent.change(input, { target: { value: 'foobar' } });
		act(() => {
			jest.advanceTimersByTime(130);
		});
		expect(searchFiles).toHaveBeenCalledTimes(2);
		expect(searchFiles).toHaveBeenLastCalledWith('foobar', [], 80, []);

		// info 旧查询结果迟到：不得回填
		await act(async () => {
			pending[0]?.resolve({
				items: [{ path: 'stale.ts', label: 'stale.ts', description: 'stale' }],
			});
			await Promise.resolve();
		});
		expect(screen.queryByText('stale.ts')).toBeNull();

		await act(async () => {
			pending[1]?.resolve({
				items: [{ path: 'fresh.ts', label: 'fresh.ts', description: 'fresh' }],
			});
			await Promise.resolve();
		});
		expect(screen.getByText('fresh.ts')).toBeTruthy();
	});

	/** 推进防抖并等待搜索结果回填 */
	async function resolveSearch(ms = 130): Promise<void> {
		await act(async () => {
			jest.advanceTimersByTime(ms);
			await Promise.resolve();
		});
	}

	it('近似结果展示单条提示，主/参考项目多组结果不重复渲染', async () => {
		const searchFiles = jest.fn(
			async (): Promise<FileSearchResult> => ({
				approximate: true,
				items: [
					{ path: 'src/main.ts', label: 'main.ts', description: 'src' },
					{ path: 'ref::src/ref.ts', label: 'ref.ts', description: 'ref • src' },
				],
			}),
		);
		renderPalette({ searchFiles, referenceNames: { ref: 'ref' } });
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ma' } });
		await resolveSearch();

		expect(screen.getAllByText('quickOpen.hint.approximate')).toHaveLength(1);
		expect(screen.getByText('main.ts')).toBeTruthy();
		expect(screen.getByText('ref.ts')).toBeTruthy();
	});

	it('精确结果或缺失近似字段时不展示提示（向后兼容）', async () => {
		const searchFiles = jest.fn(
			async (): Promise<FileSearchResult> => ({
				items: [{ path: 'src/main.ts', label: 'main.ts', description: 'src' }],
			}),
		);
		renderPalette({ searchFiles });
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ma' } });
		await resolveSearch();

		expect(screen.queryByText('quickOpen.hint.approximate')).toBeNull();
		expect(screen.getByText('main.ts')).toBeTruthy();
	});

	it('精确空搜索不展示近似提示', async () => {
		const searchFiles = jest.fn(
			async (): Promise<FileSearchResult> => ({ items: [], approximate: false }),
		);
		renderPalette({ searchFiles });
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } });
		await resolveSearch();

		expect(screen.queryByText('quickOpen.hint.approximate')).toBeNull();
		expect(screen.getByText('quickOpen.emptyNoMatch')).toBeTruthy();
	});

	it('近似空搜索仍展示提示，避免把可能漏掉的命中误报为无结果', async () => {
		const searchFiles = jest.fn(
			async (): Promise<FileSearchResult> => ({ items: [], approximate: true }),
		);
		renderPalette({ searchFiles });
		fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } });
		await resolveSearch();

		expect(screen.getAllByText('quickOpen.hint.approximate')).toHaveLength(1);
		expect(screen.getByText('quickOpen.emptyNoMatch')).toBeTruthy();
	});
});
