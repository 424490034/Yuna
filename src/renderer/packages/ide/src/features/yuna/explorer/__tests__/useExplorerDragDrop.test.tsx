/**
 * useExplorerDragDrop 测试 — 拖拽编排行为：仓内移动（目录行落点/文件行取父目录/自嵌套拒绝/跨根拒绝）、
 * 仓外文件导入（getPathForFile 解析绝对路径）、悬停 500ms 自动展开（同目标不重臂 + 防二次 toggle）。
 */

import { act, renderHook } from '@testing-library/react';
import type { DragEvent } from 'react';
import {
	EXPLORER_DRAGOUT_MIME,
	EXPLORER_DRAG_MIME,
	URI_LIST_MIME,
	getExplorerDragPayload,
	parseFileUriList,
	setExplorerDragPayload,
} from '../../../../../../agent-chat/src/utils/explorerDropImport';
import { useExplorerDragDrop, type UseExplorerDragDropParams } from '../../../../../../agent-chat/src/explorer/useExplorerDragDrop';
import type { ExplorerNode } from '../../../../../../agent-chat/src/explorer/explorerModel';
import type { ExplorerRow } from '../../../../../../agent-chat/src/explorer/flattenRows';
import type { WorkspaceExplorerActions } from '../../../../../../agent-chat/src/explorer/types';

/** 构造树节点（parent 链按传入挂接；rootKey 缺省 rk） */
function makeNode(rel: string, kind: 'file' | 'dir', parent: ExplorerNode | null, rootKey = 'rk'): ExplorerNode {
	return {
		rel,
		name: rel === '' ? 'proj' : rel.slice(rel.lastIndexOf('/') + 1),
		kind,
		rootKey,
		parent,
		children: kind === 'dir' ? [] : null,
		loaded: kind === 'dir',
		ignored: false,
		mtimeMs: 0,
	};
}

/** 构造可见行（无压缩链；键与 model 规则一致 rootKey:rel） */
function makeRow(node: ExplorerNode, depth: number): ExplorerRow {
	return { key: `${node.rootKey}:${node.rel}`, node, depth, trail: [node], isTruncationMarker: false, nestedCount: 0 };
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

/** 构造合成 DataTransfer（types/files 可注入；setData/getData 走 Map 存储，setData 同步 types 模拟真实行为） */
function makeDataTransfer(types: string[], files: File[] = []): DataTransfer {
	const store = new Map<string, string>();
	return {
		types,
		files,
		effectAllowed: 'uninitialized',
		dropEffect: 'uninitialized',
		setData: (t: string, v: string) => {
			store.set(t, v);
			if (!types.includes(t)) {
				types.push(t);
			}
		},
		getData: (t: string) => store.get(t) ?? '',
	} as unknown as DataTransfer;
}

/** 构造合成拖拽事件 */
function makeDragEvent(dt: DataTransfer): DragEvent {
	return { dataTransfer: dt, preventDefault: jest.fn(), stopPropagation: jest.fn() } as unknown as DragEvent;
}

/** 构造带压缩链命中段的拖拽事件（目标元素暴露 data-segment-index） */
function makeSegmentDragEvent(dt: DataTransfer, segmentIndex: number): DragEvent {
	const target = {
		closest: () => ({
			getAttribute: (name: string) => (name === 'data-segment-index' ? String(segmentIndex) : null),
		}),
	};
	return { dataTransfer: dt, preventDefault: jest.fn(), stopPropagation: jest.fn(), target } as unknown as DragEvent;
}

/** 构造压缩链行（trail 多段，末段为链尾节点） */
function makeCompressedRow(trail: ExplorerNode[], depth: number): ExplorerRow {
	const tail = trail[trail.length - 1];
	return { key: `${tail.rootKey}:${tail.rel}`, node: tail, depth, trail, isTruncationMarker: false, nestedCount: 0 };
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

	it('拖拽结束复原本次自动展开的目录（原折叠→折叠），用户手动展开的目录不受影响', async () => {
		jest.useFakeTimers();
		try {
			const p = makeParams({ expanded: new Set(['rk:']) });
			const { result, rerender } = renderHook((props: UseExplorerDragDropParams) => useExplorerDragDrop(props), { initialProps: p });
			setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
			const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
			act(() => {
				result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
			});
			await act(async () => {
				jest.advanceTimersByTime(500);
			});
			// 自动展开一次（src 由折叠变展开）
			expect(p.toggleDir).toHaveBeenCalledTimes(1);
			// 模拟展开集合回写到父层
			rerender({ ...p, expanded: new Set(['rk:', 'rk:src']) });
			act(() => {
				result.current.onDragEnd();
			});
			// 拖拽结束再次 toggle 复原为折叠
			expect(p.toggleDir).toHaveBeenCalledTimes(2);
			expect(p.toggleDir).toHaveBeenLastCalledWith('rk', 'src');
			// 用户手动展开的目录（不在自动集合内）不会被折叠
			act(() => {
				result.current.onDragEnd();
			});
			expect(p.toggleDir).toHaveBeenCalledTimes(2);
		} finally {
			jest.useRealTimers();
		}
	});

	it('投放到悬停自动展开的目录：投放后目标目录保持展开，不被复原折叠', async () => {
		jest.useFakeTimers();
		try {
			const p = makeParams({ expanded: new Set(['rk:']) });
			const { result, rerender } = renderHook((props: UseExplorerDragDropParams) => useExplorerDragDrop(props), { initialProps: p });
			setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
			const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
			act(() => {
				result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
			});
			await act(async () => {
				jest.advanceTimersByTime(500);
			});
			// 悬停自动展开 src
			expect(p.toggleDir).toHaveBeenCalledTimes(1);
			expect(p.toggleDir).toHaveBeenCalledWith('rk', 'src');
			// 模拟展开集合回写到父层
			rerender({ ...p, expanded: new Set(['rk:', 'rk:src']) });
			await act(async () => {
				result.current.onRowDrop(makeDragEvent(dt), rows[1]);
			});
			// 投放目标保留展开：不出现复原折叠 src 的第二次 toggle
			expect(p.toggleDir).toHaveBeenCalledTimes(1);
			expect(p.moveEntries).toHaveBeenCalledWith('src', [{ rel: 'a.ts', isDir: false }]);
		} finally {
			jest.useRealTimers();
		}
	});

	it('参考根（路径形态 rootKey 含冒号）悬停自动展开后拖拽结束可正确复原', async () => {
		jest.useFakeTimers();
		try {
			/** 参考根键（路径形态，含冒号） */
			const refRoot = 'd:/ref';
			const refRootNode = makeNode('', 'dir', null, refRoot);
			const libNode = makeNode('lib', 'dir', refRootNode, refRoot);
			const refRows = [makeRow(refRootNode, 0), makeRow(libNode, 1)];
			const toggleDir = jest.fn();
			const params: UseExplorerDragDropParams = {
				rows: refRows,
				selection: { focusKey: `${refRoot}:lib`, selected: new Set([`${refRoot}:lib`]), anchorKey: `${refRoot}:lib` },
				actionsOfRow: () =>
					({
						moveEntries: jest.fn(async () => true),
						importEntries: jest.fn(async () => true),
					}) as unknown as WorkspaceExplorerActions,
				rootKeyOfRow: (row) => row?.node.rootKey ?? refRoot,
				shell: undefined,
				expanded: new Set([`${refRoot}:`]),
				ensureDirLoaded: jest.fn(async () => undefined),
				toggleDir,
				refresh: jest.fn(),
			};
			const { result, rerender } = renderHook((props: UseExplorerDragDropParams) => useExplorerDragDrop(props), {
				initialProps: params,
			});
			setExplorerDragPayload({ rootKey: refRoot, items: [{ rel: 'a.ts', isDir: false }] });
			const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
			act(() => {
				result.current.onRowDragOver(makeDragEvent(dt), refRows[1]);
			});
			await act(async () => {
				jest.advanceTimersByTime(500);
			});
			expect(toggleDir).toHaveBeenCalledWith(refRoot, 'lib');
			// 模拟展开集合回写
			rerender({ ...params, expanded: new Set([`${refRoot}:`, `${refRoot}:lib`]) });
			act(() => {
				result.current.onDragEnd();
			});
			// 复原调用携带完整路径根键（不被冒号切分截断）
			expect(toggleDir).toHaveBeenLastCalledWith(refRoot, 'lib');
			expect(toggleDir).toHaveBeenCalledTimes(2);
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

	it('dragStart 拖出：写入 uri-list 与来源标记（中文/反斜杠路径编码可往返），多选整批同写', () => {
		const p = makeParams({
			selection: { focusKey: 'rk:a.ts', selected: new Set(['rk:a.ts', 'rk:src']), anchorKey: 'rk:a.ts' },
			resolveAbsPath: (rootKey, rel) => (rootKey === 'rk' ? `D:\\work\\rk\\${rel.replace(/\//g, '\\')}` : null),
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		const dt = makeDataTransfer([]);
		act(() => {
			result.current.onRowDragStart(makeDragEvent(dt), rows[3]);
		});
		// 多选整批：目录条目不参与拖出，仅文件 a.ts 一条 URI，反斜杠已归一
		expect(dt.types).toContain(EXPLORER_DRAGOUT_MIME);
		expect(dt.types).toContain(URI_LIST_MIME);
		expect(parseFileUriList(dt.getData(URI_LIST_MIME))).toEqual(['D:/work/rk/a.ts']);
		// 未选中行拖拽：仅携带自身（中文路径编码往返）
		const dt2 = makeDataTransfer([]);
		act(() => {
			result.current.onRowDragStart(makeDragEvent(dt2), rows[4]);
		});
		expect(parseFileUriList(dt2.getData(URI_LIST_MIME))).toEqual(['D:/work/rk/src/b.ts']);
	});

	it('dragStart 拖出：无 resolveAbsPath 或部分条目不可解析时不写 uri-list（宁缺勿错开）', () => {
		// 未提供 resolveAbsPath：不写任何拖出数据
		const pNone = makeParams();
		const { result: rNone } = renderHook(() => useExplorerDragDrop(pNone));
		const dtNone = makeDataTransfer([]);
		act(() => {
			rNone.current.onRowDragStart(makeDragEvent(dtNone), rows[3]);
		});
		expect(dtNone.types).not.toContain(URI_LIST_MIME);
		expect(dtNone.types).not.toContain(EXPLORER_DRAGOUT_MIME);
		// 提供但返回 null：整批放弃（防半截批次开错档）
		const pPartial = makeParams({ resolveAbsPath: () => null });
		const { result: rPartial } = renderHook(() => useExplorerDragDrop(pPartial));
		const dtPartial = makeDataTransfer([]);
		act(() => {
			rPartial.current.onRowDragStart(makeDragEvent(dtPartial), rows[3]);
		});
		expect(dtPartial.types).not.toContain(URI_LIST_MIME);
		expect(dtPartial.types).not.toContain(EXPLORER_DRAGOUT_MIME);
		// 纯目录批次（拖选中目录行）：目录不参与拖出，不写 uri-list
		const pDir = makeParams({
			selection: { focusKey: 'rk:src', selected: new Set(['rk:src']), anchorKey: 'rk:src' },
			resolveAbsPath: () => 'D:/work/rk/src',
		});
		const { result: rDir } = renderHook(() => useExplorerDragDrop(pDir));
		const dtDir = makeDataTransfer([]);
		act(() => {
			rDir.current.onRowDragStart(makeDragEvent(dtDir), rows[1]);
		});
		expect(dtDir.types).not.toContain(URI_LIST_MIME);
		expect(dtDir.types).not.toContain(EXPLORER_DRAGOUT_MIME);
	});
});
describe('useExplorerDragDrop 覆盖导入与失败提示', () => {
	it('确认覆盖：只把冲突名作为 overwriteNames 传入，不再整批 overwrite', async () => {
		/** 导入通道桩（带第三参类型以便断言） */
		const importEntries = jest.fn(
			async (
				_dest: string,
				_absPaths: string[],
				_options?: { overwriteNames?: string[]; overwrite?: boolean },
			) => true,
		);
		const p = makeParams({
			actionsOfRow: () => ({ importEntries }) as unknown as WorkspaceExplorerActions,
			shell: { getPathForFile: jest.fn(() => 'D:/ext/a.txt') } as unknown as NonNullable<Window['yunaShell']>,
			existingNamesOf: async () => new Set(['a.txt']),
			confirmOverwrite: async () => true,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		const dt = makeDataTransfer(['Files'], [new File(['x'], 'a.txt')]);
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(importEntries).toHaveBeenCalledTimes(1);
		/** 导入选项（第三参） */
		expect(importEntries.mock.calls[0][2]).toEqual({ overwriteNames: ['a.txt'], onImported: expect.any(Function) });
	});

	it('取消覆盖确认：不传 overwriteNames，按增量命名导入', async () => {
		/** 导入通道桩 */
		const importEntries = jest.fn(async () => true);
		const p = makeParams({
			actionsOfRow: () => ({ importEntries }) as unknown as WorkspaceExplorerActions,
			shell: { getPathForFile: jest.fn(() => 'D:/ext/a.txt') } as unknown as NonNullable<Window['yunaShell']>,
			existingNamesOf: async () => new Set(['a.txt']),
			confirmOverwrite: async () => false,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		const dt = makeDataTransfer(['Files'], [new File(['x'], 'a.txt')]);
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(importEntries).not.toHaveBeenCalled();
	});

	it('复制投放失败：复用错误翻译提示只读目标文案', async () => {
		/** 复制粘贴桩（只读目标失败） */
		const pasteEntries = jest.fn(async () => ({
			ok: false,
			moved: [],
			copied: [],
			failed: ['a.ts'],
			errorCode: 'path-readonly',
		}));
		const notifyError = jest.fn();
		const p = makeParams({
			actionsOfRow: () => ({ pasteEntries }) as unknown as WorkspaceExplorerActions,
			notifyError,
			t: (key: string) => key,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		/** 复制语义拖拽事件（Ctrl 按下） */
		const copyEvent = {
			dataTransfer: dt,
			preventDefault: jest.fn(),
			stopPropagation: jest.fn(),
			ctrlKey: true,
		} as unknown as DragEvent;
		await act(async () => {
			result.current.onRowDrop(copyEvent, rows[1]);
		});
		expect(pasteEntries).toHaveBeenCalledWith('src', 'copy', [{ rel: 'a.ts', isDir: false }], {});
		expect(notifyError).toHaveBeenCalledWith('explorer.errTargetReadonly');
	});

	it('移动投放失败：提示未完成移动计数文案', async () => {
		/** 移动通道桩（整批失败） */
		const moveEntries = jest.fn(async () => false);
		const notifyError = jest.fn();
		const p = makeParams({
			actionsOfRow: () => ({ moveEntries }) as unknown as WorkspaceExplorerActions,
			notifyError,
			t: (key: string) => key,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(notifyError).toHaveBeenCalledWith('explorer.moveFailedCount');
	});

	it('跨窗口拖拽：模块在途载荷缺失时从 dataTransfer 文本解析并完成移动', async () => {
		const p = makeParams();
		const { result } = renderHook(() => useExplorerDragDrop(p));
		// 模块级载荷为空（跨窗口场景），仅 dataTransfer 携带可解析载荷
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		dt.setData(EXPLORER_DRAG_MIME, JSON.stringify({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] }));
		act(() => {
			result.current.onRowDragOver(makeDragEvent(dt), rows[1]);
		});
		// 内容不可读时按目标可投性放行：高亮合法目录行并给出移动光标
		expect(dt.dropEffect).toBe('move');
		expect(result.current.dropTargetKey).toBe('rk:src');
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(p.moveEntries).toHaveBeenCalledWith('src', [{ rel: 'a.ts', isDir: false }]);
	});
});
describe('useExplorerDragDrop 确定性收口与压缩段文案', () => {
	it('仓外导入成功：完成后回调 settled(ok=true)', async () => {
		const onExternalImportSettled = jest.fn();
		const p = makeParams({ onExternalImportSettled });
		const { result } = renderHook(() => useExplorerDragDrop(p));
		const dt = makeDataTransfer(['Files'], [new File(['x'], 'a.txt')]);
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(p.importEntries).toHaveBeenCalledTimes(1);
		expect(onExternalImportSettled).toHaveBeenCalledWith({ ok: true });
	});

	it('仓外导入失败：完成后回调 settled(ok=false)', async () => {
		const onExternalImportSettled = jest.fn();
		const importEntries = jest.fn(async () => false);
		const p = makeParams({
			actionsOfRow: () => ({ importEntries }) as unknown as WorkspaceExplorerActions,
			onExternalImportSettled,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		const dt = makeDataTransfer(['Files'], [new File(['x'], 'a.txt')]);
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), rows[1]);
		});
		expect(importEntries).toHaveBeenCalledTimes(1);
		expect(onExternalImportSettled).toHaveBeenCalledWith({ ok: false });
	});

	it('根重排执行完成：回调 settled(true)', async () => {
		const mainRootNode = makeNode('', 'dir', null, 'main');
		const refRootNode = makeNode('', 'dir', null, 'ref');
		const reorderRows = [makeRow(mainRootNode, 0), makeRow(refRootNode, 0)];
		const onReorderRoots = jest.fn(async () => undefined);
		const onRootReorderSettled = jest.fn();
		const p = makeParams({
			rows: reorderRows,
			actionsOfRow: () =>
				({ moveEntries: jest.fn(async () => true), importEntries: jest.fn(async () => true) }) as unknown as WorkspaceExplorerActions,
			onReorderRoots,
			reorderableRootKeys: ['ref'],
			onRootReorderSettled,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'main', items: [], isRoot: true });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		await act(async () => {
			result.current.onRowDrop(makeDragEvent(dt), reorderRows[1]);
		});
		expect(onReorderRoots).toHaveBeenCalledWith('main', 'ref', 'before');
		expect(onRootReorderSettled).toHaveBeenCalledWith(true);
	});

	it('压缩段投放：确认文案与落点展示命中段真实目录名', async () => {
		const aNode = makeNode('a', 'dir', rootNode);
		const bNode = makeNode('a/b', 'dir', aNode);
		const cNode = makeNode('a/b/c', 'dir', bNode);
		const compressedRow = makeCompressedRow([aNode, bNode, cNode], 1);
		const beforeDrop = jest.fn(async () => true);
		const p = makeParams({
			rows: [...rows, compressedRow],
			describeDest: () => 'a/b/c',
			beforeDrop,
		});
		const { result } = renderHook(() => useExplorerDragDrop(p));
		setExplorerDragPayload({ rootKey: 'rk', items: [{ rel: 'a.ts', isDir: false }] });
		const dt = makeDataTransfer([EXPLORER_DRAG_MIME]);
		await act(async () => {
			result.current.onRowDrop(makeSegmentDragEvent(dt, 1), compressedRow);
		});
		expect(beforeDrop).toHaveBeenCalledWith(
			expect.objectContaining({ mode: 'move', destLabel: 'a/b', destRel: 'a/b', segmentIndex: 1, count: 1 }),
		);
		expect(p.moveEntries).toHaveBeenCalledWith('a/b', [{ rel: 'a.ts', isDir: false }]);
	});
});
