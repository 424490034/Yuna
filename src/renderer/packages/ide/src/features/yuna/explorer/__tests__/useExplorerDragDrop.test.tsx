/**
 * useExplorerDragDrop 测试 — 拖拽编排行为：仓内移动（目录行落点/文件行取父目录/自嵌套拒绝/跨根拒绝）、
 * 仓外文件导入（getPathForFile 解析绝对路径）、悬停 500ms 自动展开（同目标不重臂 + 防二次 toggle）。
 */

import { act, renderHook } from '@testing-library/react';
import type { DragEvent } from 'react';
import {
	EXPLORER_DRAG_MIME,
	getExplorerDragPayload,
	setExplorerDragPayload,
} from '../../utils/explorerDropImport';
import { useExplorerDragDrop, type UseExplorerDragDropParams } from '../useExplorerDragDrop';
import type { ExplorerNode } from '../explorerModel';
import type { ExplorerRow } from '../flattenRows';
import type { WorkspaceExplorerActions } from '../types';

/** 构造树节点（parent 链按传入挂接；rootKey 固定 rk） */
function makeNode(rel: string, kind: 'file' | 'dir', parent: ExplorerNode | null): ExplorerNode {
	return {
		rel,
		name: rel === '' ? 'proj' : rel.slice(rel.lastIndexOf('/') + 1),
		kind,
		rootKey: 'rk',
		parent,
		children: kind === 'dir' ? [] : null,
		loaded: kind === 'dir',
		ignored: false,
		mtimeMs: 0,
	};
}

/** 构造可见行（无压缩链；键与 model 规则一致 rootKey:rel） */
function makeRow(node: ExplorerNode, depth: number): ExplorerRow {
	return { key: `rk:${node.rel}`, node, depth, trail: [node], isTruncationMarker: false, nestedCount: 0 };
}

const rootNode = makeNode('', 'dir', null);
const srcNode = makeNode('src', 'dir', rootNode);
const childNode = makeNode('src/child', 'dir', srcNode);
const aFileNode = makeNode('a.ts', 'file', rootNode);
const bFileNode = makeNode('src/b.ts', 'file', srcNode);

/** 可见行集合：根 / src(dir) / src/child(dir) / a.ts / src/b.ts */
const rows: ExplorerRow[] = [
	makeRow(rootNode, 0),
	makeRow(srcNode, 1),
	makeRow(childNode, 2),
	makeRow(aFileNode, 1),
	makeRow(bFileNode, 2),
];

/** 构造动作桥 mock（默认 moveEntries/importEntries 成功） */
function makeActions(): { actions: WorkspaceExplorerActions; moveEntries: jest.Mock; importEntries: jest.Mock } {
	const moveEntries = jest.fn(async () => true);
	const importEntries = jest.fn(async () => true);
	return { actions: { moveEntries, importEntries } as unknown as WorkspaceExplorerActions, moveEntries, importEntries };
}

/** 构造合成 DataTransfer（types/files 可注入；setData/getData 走 Map 存储） */
function makeDataTransfer(types: string[], files: File[] = []): DataTransfer {
	const store = new Map<string, string>();
	return {
		types,
		files,
		effectAllowed: 'uninitialized',
		dropEffect: 'uninitialized',
		setData: (t: string, v: string) => {
			store.set(t, v);
		},
		getData: (t: string) => store.get(t) ?? '',
	} as unknown as DataTransfer;
}

/** 构造合成拖拽事件 */
function makeDragEvent(dt: DataTransfer): DragEvent {
	return { dataTransfer: dt, preventDefault: jest.fn(), stopPropagation: jest.fn() } as unknown as DragEvent;
}

/** 构造 hook 参数（默认已展开仓根、moveEntries 成功、shell 提供 getPathForFile） */
function makeParams(over: Partial<UseExplorerDragDropParams> = {}): UseExplorerDragDropParams & { moveEntries: jest.Mock; importEntries: jest.Mock; toggleDir: jest.Mock; ensureDirLoaded: jest.Mock; refresh: jest.Mock } {
	const { moveEntries, importEntries, actions } = makeActions();
	const toggleDir = jest.fn();
	const ensureDirLoaded = jest.fn(async () => undefined);
	const refresh = jest.fn();
	const params: UseExplorerDragDropParams = {
		rows,
		selection: { focusKey: 'rk:a.ts', selected: new Set(['rk:a.ts']), anchorKey: 'rk:a.ts' },
		actionsOfRow: (row) => (row === null || row.node.rootKey === 'rk' ? actions : null),
		rootKeyOfRow: (row) => row?.node.rootKey ?? 'rk',
		shell: { getPathForFile: jest.fn(() => 'D:/ext/a.txt') } as unknown as NonNullable<Window['yunaShell']>,
		expanded: new Set(['rk:']),
		ensureDirLoaded,
		toggleDir,
		refresh,
		...over,
	};
	return { ...params, moveEntries, importEntries, toggleDir, ensureDirLoaded, refresh };
}

afterEach(() => {
	// 清理模块级在途载荷，避免跨用例污染
	setExplorerDragPayload(null);
});

describe('useExplorerDragDrop', () => {
	it('仓内拖拽投放到目录行：moveEntries 收到目标目录与在途条目，成功后展开目标并刷新', async () => {
		const p = makeParams();
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		act(() => {
			result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
		});
		expect(dt.dropEffect).toBe('move');
		expect(result.current.dropTargetKey).toBe('rk:src');
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(p.moveEntries).toHaveBeenCalledTimes(1);
		expect(p.moveEntries).toHaveBeenCalledWith('src', [{ rel: 'a.ts', isDir: false }]);
		// 投放成功：未展开的目标目录被展开 + 手动刷新即时反馈
		expect(p.toggleDir).toHaveBeenCalledWith('rk', 'src');
		expect(p.refresh).toHaveBeenCalledTimes(1);
		// 在途载荷已同步清除
		expect(getExplorerDragPayload()).toBeNull();
		expect(result.current.dropTargetKey).toBeNull();
	});

	it('投放到文件行：落点取其父目录', async () => {
		const p = makeParams();
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'src/b.ts', isDir: false }] });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[3]);
		});
		expect(p.moveEntries).toHaveBeenCalledWith('', [{ rel: 'src/b.ts', isDir: false }]);
	});

	it('目录拖进自身子目录：dragover 拒绝且 drop 不触发移动', () => {
		const p = makeParams();
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'src', isDir: true }] });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		act(() => {
			result.current.onRowDragOver(makeDragEvent(dt), rows[2]);
		});
		expect(dt.dropEffect).toBe('none');
		expect(result.current.dropTargetKey).toBeNull();
		act(() => {
			result.current.onRowDrop(makeDragEvent(dt), rows[2]);
		});
		expect(p.moveEntries).not.toHaveBeenCalled();
	});

	it('跨根拖拽：dragover 拒绝且 drop 不触发移动', () => {
		const p = makeParams();
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'other', items: [{ rel: 'a.ts', isDir: false }] });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		act(() => {
			result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
		});
		expect(dt.dropEffect).toBe('none');
		act(() => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(p.moveEntries).not.toHaveBeenCalled();
	});

	it('仓外文件拖入：经 getPathForFile 解析后 importEntries 导入，成功后展开目标', async () => {
		const p = makeParams({
			shell: {
				getPathForFile: jest.fn().mockReturnValueOnce('D:/ext/a.txt').mockReturnValueOnce(null),
			} as unknown as NonNullable<Window['yunaShell']>,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		const dt = makeDataTransfer(['Files'], [new File(['x'], 'a.txt'), new File(['y'], 'b.txt')]);
		act(() => {
			result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
		});
		// 仓外拖入语义为复制导入（dropEffect=copy）
		expect(dt.dropEffect).toBe('copy');
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(p.importEntries).toHaveBeenCalledTimes(1);
		expect(p.importEntries).toHaveBeenCalledWith('src', ['D:/ext/a.txt']);
		expect(p.toggleDir).toHaveBeenCalledWith('rk', 'src');
	});

	it('目录行悬停 500ms 自动展开：同目标不重臂，自动展开后不重复 toggle', async () => {
		jest.useFakeTimers();
		try {
			const p = makeParams({ expanded: new Set(['rk:']) });
			const { result } = renderHook(() => useExplorerDragDrop(p));
			setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
			const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
			act(() => {
				result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
			});
			act(() => {
				jest.advanceTimersByTime(300);
			});
			// 同目标连续 dragover 不重臂（否则 500ms 永远无法到达）
			act(() => {
				result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
			});
			await act(async () => {
				jest.advanceTimersByTime(200);
			});
			expect(p.toggleDir).toHaveBeenCalledTimes(1);
			expect(p.toggleDir).toHaveBeenCalledWith('rk', 'src');
			// 移开再悬停同目录：自动展开集合兜底，不二次 toggle（防收起）
			act(() => {
				result.current.onRowDragOver(makeDragEvent(dt), rows[3]);
			});
			act(() => {
				result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
			});
			await act(async () => {
				jest.advanceTimersByTime(600);
			});
			expect(p.toggleDir).toHaveBeenCalledTimes(1);
		} finally {
			jest.useRealTimers();
		}
	});

	it('dragStart：多选整批携带；未选中行仅携带自身；截断标记行拒绝拖拽', () => {
		const p = makeParams({
			selection: { focusKey: 'rk:a.ts', selected: new Set(['rk:a.ts', 'rk:src']), anchorKey: 'rk:a.ts' },
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		const dt = makeDataTransfer([]);
		act(() => {
			result.current.onRowDragStart(makeDragEvent(dt), rows[3]);
		});
		expect(dt.effectAllowed).toBe('copyMove');
		expect(JSON.parse(dt.getData(EXPLORER_DRAG_MIME))).toEqual({
			rootKey: 'rk',
			items: [
				{ rel: 'a.ts', isDir: false },
				{ rel: 'src', isDir: true },
			],
		});
		expect(getExplorerDragPayload()).toEqual({
			rootKey: 'rk',
			items: [
				{ rel: 'a.ts', isDir: false },
				{ rel: 'src', isDir: true },
			],
		});
		// 未选中行拖拽：仅携带该行
		const dt2 = makeDataTransfer([]);
		act(() => {
			result.current.onRowDragStart(makeDragEvent(dt2), rows[4]);
		});
		expect(getExplorerDragPayload()).toEqual({ rootKey: 'rk', items: [{ rel: 'src/b.ts', isDir: false }] });
		// 截断标记行：preventDefault 拒绝拖拽
		const markerRow: ExplorerRow = { ...rows[3], isTruncationMarker: true };
		const evt = makeDragEvent(makeDataTransfer([]));
		act(() => {
			result.current.onRowDragStart(evt, markerRow);
		});
		expect(evt.preventDefault).toHaveBeenCalled();
		expect(getExplorerDragPayload()).toEqual({ rootKey: 'rk', items: [{ rel: 'src/b.ts', isDir: false }] });
	});
});
