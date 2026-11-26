/**
 * explorerQuickCommands 单测 — 命令面板命令注册表：
 * 写入后订阅可见、引用替换同步、空清单隐藏。
 */

import { act, renderHook } from '@testing-library/react';
import {
	setExplorerQuickCommands,
	useExplorerQuickCommands,
	type ExplorerQuickCommand,
} from '../explorerQuickCommands';

/** 构造命令条目 */
function command(id: string, enabled = true): ExplorerQuickCommand {
	return { id, label: id, enabled, run: () => undefined };
}

describe('explorerQuickCommands（命令注册表）', () => {
	afterEach(() => {
		act(() => setExplorerQuickCommands([]));
	});

	it('初始为空清单（无工作区时命令模式隐藏）', () => {
		const { result } = renderHook(() => useExplorerQuickCommands());
		expect(result.current).toEqual([]);
	});

	it('写入后订阅方读取到最新清单', () => {
		const { result } = renderHook(() => useExplorerQuickCommands());
		act(() => setExplorerQuickCommands([command('explorer.newFile'), command('explorer.refresh')]));
		expect(result.current.map((item) => item.id)).toEqual(['explorer.newFile', 'explorer.refresh']);
	});

	it('再次写入整体替换旧清单', () => {
		const { result } = renderHook(() => useExplorerQuickCommands());
		act(() => setExplorerQuickCommands([command('explorer.newFile')]));
		act(() => setExplorerQuickCommands([command('explorer.collapseAll', false)]));
		expect(result.current).toHaveLength(1);
		expect(result.current[0]?.enabled).toBe(false);
	});

	it('仅闭包变化但语义相同不触发订阅重渲染', () => {
		// info 渲染次数计数
		let renders = 0;
		const { result } = renderHook(() => {
			renders += 1;
			return useExplorerQuickCommands();
		});
		act(() => setExplorerQuickCommands([command('explorer.newFile')]));
		// info 基线渲染次数
		const before = renders;
		// info 同 id/label/enabled，但 run 闭包新建
		act(() => setExplorerQuickCommands([{ ...command('explorer.newFile'), run: () => undefined }]));
		expect(renders).toBe(before);
		expect(result.current[0]?.id).toBe('explorer.newFile');
	});
});
