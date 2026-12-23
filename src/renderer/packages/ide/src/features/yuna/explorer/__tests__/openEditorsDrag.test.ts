/**
 * openEditorsDrag 测试 — Open Editors 行拖拽会话标记、拖出开档载荷与源隔离（不接收资源管理器树拖入）。
 */

import {
	OPEN_EDITORS_DRAG_MIME,
	OPEN_EDITORS_DRAGOUT_MIME,
	beginOpenEditorsTabDrag,
	endOpenEditorsTabDrag,
	acceptOpenEditorsDrop,
	isOpenEditorsDrag,
	isOpenEditorsDragOutDrag,
	isExternalOpenEditorsDrop,
	buildOpenEditorsDragOutUriList,
} from '../../../../../../agent-chat/src/explorer/openEditorsDrag';
import {
	buildFileUriList,
	EXPLORER_DRAG_MIME,
	EXPLORER_DRAGOUT_MIME,
	URI_LIST_MIME,
} from '../../../../../../agent-chat/src/utils/explorerDropImport';

/** 构造最小 DataTransfer 形状（types 只读列表 + setData/getData 存储） */
function makeDataTransfer(types: string[]): DataTransfer {
	const store = new Map<string, string>();
	return {
		types,
		effectAllowed: 'uninitialized',
		dropEffect: 'none',
		files: [] as unknown as FileList,
		items: [] as unknown as DataTransferItemList,
		setData: (type: string, value: string) => {
			store.set(type, value);
		},
		getData: (type: string) => store.get(type) ?? '',
		clearData: () => {
			store.clear();
		},
		setDragImage: () => undefined,
	} as DataTransfer;
}

describe('isOpenEditorsDrag / acceptOpenEditorsDrop', () => {
	it('携带会话标记的拖拽为内部重排', () => {
		expect(isOpenEditorsDrag([OPEN_EDITORS_DRAG_MIME])).toBe(true);
		expect(acceptOpenEditorsDrop([OPEN_EDITORS_DRAG_MIME])).toBe('internal');
	});

	it('资源管理器树拖拽不被接受（源隔离）', () => {
		expect(acceptOpenEditorsDrop([EXPLORER_DRAG_MIME])).toBe('reject');
	});

	it('操作系统文件拖放接受为外部投放', () => {
		expect(acceptOpenEditorsDrop(['Files'])).toBe('external');
		expect(isExternalOpenEditorsDrop(['Files'])).toBe(true);
	});

	it('uri-list 与资源管理器拖出标记接受为外部投放', () => {
		expect(acceptOpenEditorsDrop([URI_LIST_MIME])).toBe('external');
		expect(acceptOpenEditorsDrop([EXPLORER_DRAGOUT_MIME])).toBe('external');
		expect(acceptOpenEditorsDrop([OPEN_EDITORS_DRAGOUT_MIME])).toBe('external');
	});

	it('纯文本拖放不被接受', () => {
		expect(acceptOpenEditorsDrop(['text/plain'])).toBe('reject');
		expect(isExternalOpenEditorsDrop(['text/plain'])).toBe(false);
	});

	it('会话标记 + 树标记并存时仍拒绝（树源优先隔离）', () => {
		expect(acceptOpenEditorsDrop([OPEN_EDITORS_DRAG_MIME, EXPLORER_DRAG_MIME])).toBe('reject');
	});
});

describe('beginOpenEditorsTabDrag / endOpenEditorsTabDrag', () => {
	it('拖拽开始登记会话标记与来源 tab id，结束后可读回', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		beginOpenEditorsTabDrag(event, { fromTabId: 'tab:1', absPath: null });
		expect(endOpenEditorsTabDrag(event)).toBe('tab:1');
	});

	it('文本兜底：dragover 阶段后标记仍在（getData 可读）', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		beginOpenEditorsTabDrag(event, { fromTabId: 'tab:x', absPath: null });
		expect(dt.getData('text/plain')).toBe('tab:x');
	});

	it('无来源数据返回 null', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		expect(endOpenEditorsTabDrag(event)).toBeNull();
	});
});

describe('拖出到编辑器区载荷', () => {
	it('带绝对路径时写入来源标记与 uri-list', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		const absPath = 'D:\\work\\项目\\a.ts';
		beginOpenEditorsTabDrag(event, { fromTabId: 'tab:1', absPath });
		expect(dt.getData(OPEN_EDITORS_DRAGOUT_MIME)).toBe('');
		expect(dt.getData(URI_LIST_MIME)).toBe(buildFileUriList([absPath]));
	});

	it('无绝对路径时仅写来源标记，不写 uri-list', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		beginOpenEditorsTabDrag(event, { fromTabId: 'tab:1', absPath: null });
		expect(dt.getData(OPEN_EDITORS_DRAGOUT_MIME)).toBe('');
		expect(dt.getData(URI_LIST_MIME)).toBe('');
	});

	it('内部重排关闭时仍写 uri-list 与拖出来源标记（允许拖出开档）', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		const absPath = 'D:\\work\\项目\\a.ts';
		beginOpenEditorsTabDrag(event, { fromTabId: 'tab:1', absPath, reorder: false });
		expect(dt.getData(OPEN_EDITORS_DRAGOUT_MIME)).toBe('');
		expect(dt.getData(URI_LIST_MIME)).toBe(buildFileUriList([absPath]));
		expect(dt.effectAllowed).toBe('copy');
	});

	it('来源标记判定与空路径 uri-list 构造', () => {
		expect(isOpenEditorsDragOutDrag([OPEN_EDITORS_DRAGOUT_MIME])).toBe(true);
		expect(isOpenEditorsDragOutDrag([OPEN_EDITORS_DRAG_MIME])).toBe(false);
		expect(buildOpenEditorsDragOutUriList(null)).toBeNull();
		expect(buildOpenEditorsDragOutUriList('D:/a.ts')).toBe(buildFileUriList(['D:/a.ts']));
	});
});
