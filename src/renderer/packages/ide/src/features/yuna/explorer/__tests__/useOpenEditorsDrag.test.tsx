/**
 * useOpenEditorsDrag 测试 — 行间重排门禁、拖出开档载荷与外部文件投放：
 * 重排关闭时仅承载拖出/外部投放；外部 uri-list 与 OS 文件兜底解析均能上抛。
 */

import { act, renderHook } from '@testing-library/react';
import type { DragEvent } from 'react';
import { URI_LIST_MIME, EXPLORER_DRAG_MIME } from '../../../../../../agent-chat/src/utils/explorerDropImport';
import { OPEN_EDITORS_DRAG_MIME, OPEN_EDITORS_DRAGOUT_MIME } from '../../../../../../agent-chat/src/explorer/openEditorsDrag';
import { useOpenEditorsDrag, type UseOpenEditorsDragParams } from '../../../../../../agent-chat/src/explorer/useOpenEditorsDrag';

/** 构造合成 DataTransfer（setData 同步登记类型，模拟真实行为） */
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

/** 构造行元素（几何中心 11px，用于落点判定；子元素包含判定恒为否） */
function makeRowElement(): Element {
	return {
		getBoundingClientRect: () => ({ top: 0, height: 22 }),
		contains: () => false,
	} as unknown as Element;
}

/** 构造合成拖拽事件 */
function makeDragEvent(dt: DataTransfer, clientY = 0): DragEvent {
	return {
		dataTransfer: dt,
		nativeEvent: { clientY, dataTransfer: dt },
		currentTarget: makeRowElement(),
		preventDefault: jest.fn(),
		stopPropagation: jest.fn(),
	} as unknown as DragEvent;
}

/** 构造 hook 参数（默认允许重排） */
function makeParams(over: Partial<UseOpenEditorsDragParams> = {}): UseOpenEditorsDragParams {
	return {
		tabIds: ['t1', 't2', 't3'],
		onReorder: jest.fn(),
		reorderEnabled: true,
		resolveAbsPath: jest.fn(() => 'D:/proj/src/a.ts'),
		...over,
	};
}

describe('拖拽开始', () => {
	it('允许重排时写入会话标记、来源标记与 uri-list', () => {
		const p = makeParams();
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer([]);
		act(() => {
			result.current.handleDragStart(makeDragEvent(dt), 't2');
		});
		expect(dt.effectAllowed).toBe('all');
		expect(dt.getData(OPEN_EDITORS_DRAG_MIME)).toBe('t2');
		expect(dt.getData(OPEN_EDITORS_DRAGOUT_MIME)).toBe('');
		expect(dt.getData(URI_LIST_MIME)).toBe('file://D:/proj/src/a.ts');
	});

	it('重排关闭时仅承载拖出开档（effectAllowed=copy）', () => {
		const p = makeParams({ reorderEnabled: false });
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer([]);
		act(() => {
			result.current.handleDragStart(makeDragEvent(dt), 't1');
		});
		expect(dt.effectAllowed).toBe('copy');
		expect(dt.getData(OPEN_EDITORS_DRAGOUT_MIME)).toBe('');
	});
});

describe('行间重排', () => {
	it('悬停下半区给出 after 指示线与 move 效果，投放回传重排', () => {
		const onReorder = jest.fn();
		const p = makeParams({ onReorder });
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer([]);
		act(() => {
			result.current.handleDragStart(makeDragEvent(dt), 't1');
		});
		act(() => {
			result.current.handleDragOver(makeDragEvent(dt, 20), 't3');
		});
		expect(result.current.dropTarget).toEqual({ tabId: 't3', position: 'after' });
		expect(dt.dropEffect).toBe('move');
		act(() => {
			result.current.handleDrop(makeDragEvent(dt, 20), 't3');
		});
		expect(onReorder).toHaveBeenCalledWith('t1', 't3', 'after');
		expect(result.current.dropTarget).toBeNull();
	});

	it('重排关闭时不接受内部投放', () => {
		const onReorder = jest.fn();
		const p = makeParams({ onReorder, reorderEnabled: false });
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer([]);
		act(() => {
			result.current.handleDragStart(makeDragEvent(dt), 't1');
		});
		act(() => {
			result.current.handleDragOver(makeDragEvent(dt, 5), 't2');
		});
		expect(result.current.dropTarget).toBeNull();
		act(() => {
			result.current.handleDrop(makeDragEvent(dt, 5), 't2');
		});
		expect(onReorder).not.toHaveBeenCalled();
	});

	it('资源管理器树拖拽被拒绝', () => {
		const onReorder = jest.fn();
		const p = makeParams({ onReorder });
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer([OPEN_EDITORS_DRAG_MIME, EXPLORER_DRAG_MIME]);
		act(() => {
			result.current.handleDragOver(makeDragEvent(dt, 5), 't2');
		});
		expect(result.current.dropTarget).toBeNull();
		act(() => {
			result.current.handleDrop(makeDragEvent(dt, 5), 't2');
		});
		expect(onReorder).not.toHaveBeenCalled();
	});

	it('拖离行清除指示线', () => {
		const p = makeParams();
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer([]);
		act(() => {
			result.current.handleDragStart(makeDragEvent(dt), 't1');
		});
		act(() => {
			result.current.handleDragOver(makeDragEvent(dt, 5), 't2');
		});
		act(() => {
			result.current.handleDragLeave(makeDragEvent(dt), 't2');
		});
		expect(result.current.dropTarget).toBeNull();
	});
});

describe('外部文件投放', () => {
	it('uri-list 解析出绝对路径并携带分组 id', () => {
		const onDropExternal = jest.fn();
		const p = makeParams({ onDropExternal });
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer([URI_LIST_MIME]);
		dt.setData(URI_LIST_MIME, 'file://D:/ext/a.txt');
		act(() => {
			result.current.handleDragOver(makeDragEvent(dt), 't1');
		});
		// info 外部文件悬停仅给出 copy 反馈，不产生重排指示线
		expect(result.current.dropTarget).toBeNull();
		expect(dt.dropEffect).toBe('copy');
		act(() => {
			result.current.handleDrop(makeDragEvent(dt), 't1', 'g1');
		});
		expect(onDropExternal).toHaveBeenCalledWith({ uris: ['D:/ext/a.txt'], groupId: 'g1' });
	});

	it('uri-list 缺失时用 OS 文件对象兜底解析', () => {
		const onDropExternal = jest.fn();
		const resolveDroppedFilePath = jest.fn(() => 'D:/ext/b.txt');
		const p = makeParams({ onDropExternal, resolveDroppedFilePath });
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const file = new File(['x'], 'b.txt');
		const dt = makeDataTransfer(['Files'], [file]);
		act(() => {
			result.current.handleDrop(makeDragEvent(dt), 't1');
		});
		expect(resolveDroppedFilePath).toHaveBeenCalledWith(file);
		expect(onDropExternal).toHaveBeenCalledWith({ uris: ['D:/ext/b.txt'] });
	});

	it('文件无法解析路径时忽略本次投放', () => {
		const onDropExternal = jest.fn();
		const p = makeParams({ onDropExternal, resolveDroppedFilePath: jest.fn(() => null) });
		const { result } = renderHook(() => useOpenEditorsDrag(p));
		const dt = makeDataTransfer(['Files'], [new File(['x'], 'b.txt')]);
		act(() => {
			result.current.handleDrop(makeDragEvent(dt), 't1');
		});
		expect(onDropExternal).not.toHaveBeenCalled();
	});
});
