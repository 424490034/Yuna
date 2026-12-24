/**
 * explorerKeyActions 键盘语义回归测试：
 * Esc 清空树选择（无过滤/无剪切态时）、Space 预览打开文件且不抢占编辑器焦点。
 */

import type React from 'react';
import { handleExplorerTreeKeyDown } from '../../../../../../agent-chat/src/explorer/explorerKeyActions';
import type { ExplorerKeyActionContext } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerKeyHandler';
import type { ExplorerNode } from '../../../../../../agent-chat/src/explorer/explorerModel';
import type { ExplorerRow } from '../../../../../../agent-chat/src/explorer/flattenRows';

/** 构造文件行（单段 trail，无压缩链） */
function makeFileRow(): ExplorerRow {
	/** 根下文件节点 */
	const node: ExplorerNode = {
		rel: 'a.ts',
		name: 'a.ts',
		kind: 'file',
		rootKey: 'rk',
		parent: null,
		children: null,
		loaded: false,
		ignored: false,
		mtimeMs: 0,
	};
	return { key: 'rk:a.ts', node, depth: 1, trail: [node], isTruncationMarker: false, nestedCount: 0 };
}

/** 构造键盘执行上下文（按用例覆盖） */
function makeContext(over: Partial<ExplorerKeyActionContext> = {}): ExplorerKeyActionContext {
	/** 文件行 */
	const row = makeFileRow();
	return {
		inlineEditing: false,
		cancelInlineEdit: jest.fn(),
		selection: { focusKey: row.key, selected: new Set([row.key]), anchorKey: row.key },
		setSelection: jest.fn(),
		keyIndex: new Map([[row.key, 0]]),
		visibleRows: [row],
		isRowExpanded: jest.fn(() => false),
		toggleRowExpanded: jest.fn(),
		onOpenFile: jest.fn(),
		focusEditor: jest.fn(),
		focusIndex: jest.fn(),
		focusParentOf: jest.fn(),
		beginRename: jest.fn(),
		handleClipboard: jest.fn(),
		requestDelete: jest.fn(),
		openFilter: jest.fn(),
		clipboard: null,
		handleCancelCut: jest.fn(),
		filterOpen: false,
		filterDraft: '',
		handleFilterEscape: jest.fn(),
		runUndo: jest.fn(),
		runRedo: jest.fn(),
		segmentNav: { state: null, activeIndexFor: () => undefined, applyKey: () => false, clear: jest.fn() },
		filesEnableTrash: true,
		isRowReadonly: jest.fn(() => false),
		containerRef: { current: null },
		rowHeight: 22,
		typeAhead: { onChar: () => null, reset: jest.fn() },
		segmentExplicitRef: { current: null },
		...over,
	};
}

/** 构造键盘事件桩（仅提供执行体读取的字段） */
function makeKeyEvent(key: string): React.KeyboardEvent & { preventDefault: jest.Mock } {
	return {
		key,
		ctrlKey: false,
		metaKey: false,
		shiftKey: false,
		altKey: false,
		preventDefault: jest.fn(),
	} as unknown as React.KeyboardEvent & { preventDefault: jest.Mock };
}

describe('explorerKeyActions Esc/Space 回归', () => {
	it('Esc：无过滤/无剪切态时清空树选择', () => {
		const ctx = makeContext();
		const e = makeKeyEvent('Escape');
		handleExplorerTreeKeyDown(e, ctx);
		expect(ctx.setSelection).toHaveBeenCalledWith({ focusKey: null, selected: new Set(), anchorKey: null });
		expect(e.preventDefault).toHaveBeenCalled();
	});

	it('Esc：剪切态优先取消剪切而非清空选择', () => {
		const ctx = makeContext({ clipboard: { mode: 'cut', items: [{ rel: 'a.ts', isDir: false }], rootKey: 'rk' } });
		handleExplorerTreeKeyDown(makeKeyEvent('Escape'), ctx);
		expect(ctx.handleCancelCut).toHaveBeenCalledTimes(1);
		expect(ctx.setSelection).not.toHaveBeenCalled();
	});

	it('Space：预览打开文件且不抢占编辑器焦点', () => {
		const ctx = makeContext();
		const e = makeKeyEvent(' ');
		handleExplorerTreeKeyDown(e, ctx);
		expect(ctx.onOpenFile).toHaveBeenCalledWith('a.ts', 'rk');
		expect(ctx.focusEditor).not.toHaveBeenCalled();
		expect(e.preventDefault).toHaveBeenCalled();
	});
});
