/**
 * quickOpenPalette 测试：符号搜索单飞——连续输入只采纳最后一次结果。
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { TFunction } from '../../../i18n';
import { QuickOpenPalette } from '../quickOpenPalette';

// info 图标模块经 react-dom/server 渲染，jsdom 下会留下 MessagePort 句柄：测试内替换为轻量占位
jest.mock('../fileTypeIcons', () => ({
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
