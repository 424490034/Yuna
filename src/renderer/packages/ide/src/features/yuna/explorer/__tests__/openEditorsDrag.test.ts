/**
 * openEditorsDrag 测试 — Open Editors 行拖拽会话标记与源隔离（不接收资源管理器树拖入）。
 */

import {
	OPEN_EDITORS_DRAG_MIME,
	beginOpenEditorsTabDrag,
	endOpenEditorsTabDrag,
	acceptOpenEditorsDrop,
	isOpenEditorsDrag,
} from '../openEditorsDrag';
import { EXPLORER_DRAG_MIME } from '../../utils/explorerDropImport';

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
	it('携带会话标记的拖拽为 Open Editors 行拖拽', () => {
		expect(isOpenEditorsDrag([OPEN_EDITORS_DRAG_MIME])).toBe(true);
	});

	it('资源管理器树拖拽不被接受（源隔离）', () => {
		expect(acceptOpenEditorsDrop([EXPLORER_DRAG_MIME])).toBe('reject');
	});

	it('操作系统文件拖放不被接受', () => {
		expect(acceptOpenEditorsDrop(['Files'])).toBe('reject');
	});

	it('纯文本拖放不被接受', () => {
		expect(acceptOpenEditorsDrop(['text/plain'])).toBe('reject');
	});

	it('会话标记 + 树标记并存时仍拒绝（树源优先隔离）', () => {
		expect(acceptOpenEditorsDrop([OPEN_EDITORS_DRAG_MIME, EXPLORER_DRAG_MIME])).toBe('reject');
	});
});

describe('beginOpenEditorsTabDrag / endOpenEditorsTabDrag', () => {
	it('拖拽开始登记会话标记与来源 tab id，结束后可读回', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		beginOpenEditorsTabDrag(event, 'tab:1');
		expect(endOpenEditorsTabDrag(event)).toBe('tab:1');
	});

	it('文本兜底：dragover 阶段后标记仍在（getData 可读）', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		beginOpenEditorsTabDrag(event, 'tab:x');
		expect(dt.getData('text/plain')).toBe('tab:x');
	});

	it('无来源数据返回 null', () => {
		const dt = makeDataTransfer([]);
		const event = { dataTransfer: dt } as unknown as DragEvent;
		expect(endOpenEditorsTabDrag(event)).toBeNull();
	});
});
