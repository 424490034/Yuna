/**
 * useExplorerRows 单测 — foldersNestsFiles 排序与 fileNesting.enabled 解耦。
 */

import { renderHook } from '@testing-library/react';
import { createExplorerModel, type ExplorerModel } from '../../../../../../agent-chat/src/explorer/explorerModel';
import { useExplorerRows, type UseExplorerRowsParams } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerRows';
import type { DirListData } from '../../../../../../agent-chat/src/explorer/types';

/** 嵌套规则（`*.ts` 收纳同名 `.js`） */
const NESTING_PATTERNS = { '*.ts': '${capture}.js' };

/** 构造 DirListData */
function dirData(entries: { name: string; isDirectory: boolean; rel: string }[]): DirListData {
	return { entries, truncated: false, total: entries.length };
}

/** 构建根 [zeta(含可嵌套文件), alpha] 的模型 */
function createModel(): ExplorerModel {
	const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
	model.loadDir(
		'rk',
		'',
		dirData([
			{ name: 'zeta', isDirectory: true, rel: 'zeta' },
			{ name: 'alpha', isDirectory: true, rel: 'alpha' },
		]),
	);
	model.loadDir(
		'rk',
		'zeta',
		dirData([
			{ name: 'main.ts', isDirectory: false, rel: 'zeta/main.ts' },
			{ name: 'main.js', isDirectory: false, rel: 'zeta/main.js' },
		]),
	);
	return model;
}

/** 构造 hook 参数 */
function makeParams(overrides: Partial<UseExplorerRowsParams>): UseExplorerRowsParams {
	return {
		model: createModel(),
		version: 0,
		expanded: new Set(['rk:']),
		sortOrder: 'default',
		sortReverse: false,
		compactFolders: true,
		fileNesting: { enabled: false, expand: false, patterns: NESTING_PATTERNS },
		lexicographic: 'default',
		bypassNesting: false,
		...overrides,
	};
}

/** 提取同级目录显示名（去掉根行） */
function dirNames(params: UseExplorerRowsParams): string[] {
	const { result } = renderHook(() => useExplorerRows(params));
	return result.current.filter((row) => row.node.rel !== '').map((row) => row.node.name);
}

describe('foldersNestsFiles 独立于 fileNesting.enabled', () => {
	it('嵌套展示关闭时仍把含嵌套子项的目录排前', () => {
		expect(dirNames(makeParams({ sortOrder: 'foldersNestsFiles' }))).toEqual(['zeta', 'alpha']);
	});

	it('嵌套展示开启时排序结果一致', () => {
		expect(
			dirNames(makeParams({ sortOrder: 'foldersNestsFiles', fileNesting: { enabled: true, expand: false, patterns: NESTING_PATTERNS } })),
		).toEqual(['zeta', 'alpha']);
	});

	it('默认排序不套用嵌套优先', () => {
		expect(dirNames(makeParams({ sortOrder: 'default' }))).toEqual(['alpha', 'zeta']);
	});
});
