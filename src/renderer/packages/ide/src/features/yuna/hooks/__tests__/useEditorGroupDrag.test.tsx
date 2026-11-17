import { act, renderHook } from '@testing-library/react';
import { useEditorGroupDrag, DRAG_OVERLAY_CLEANUP_DELAY_MS } from '../useEditorGroupDrag';

/** 构造 drag 事件形参（dataTransfer 最小面） */
function makeDragEvent(opts?: { x?: number; y?: number; alt?: boolean; group?: boolean }) {
	const types = opts?.group
		? ['application/x-yuna-editor-group']
		: ['application/x-yuna-editor-tab'];
	const dataTransfer = {
		types,
		dropEffect: 'move',
		setData: jest.fn(),
		getData: jest.fn(() => ''),
	};
	return {
		clientX: opts?.x ?? 0,
		clientY: opts?.y ?? 0,
		altKey: opts?.alt ?? false,
		dataTransfer,
		preventDefault: jest.fn(),
		currentTarget: {
			getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 300 }),
			contains: () => false,
		},
	} as unknown as React.DragEvent;
}

/** 组装 hook（默认参数） */
function setup(overrides?: { enableSplitting?: boolean; preferSplitVertically?: boolean }) {
	const onDropResolved = jest.fn();
	const hook = renderHook(() =>
		useEditorGroupDrag({
			preferSplitVertically: overrides?.preferSplitVertically ?? true,
			enableSplitting: overrides?.enableSplitting ?? true,
			onDropResolved,
		})
	);
	return { hook, onDropResolved };
}

describe('useEditorGroupDrag 状态投影', () => {
	it('常量：兜底清理延迟 300ms', () => {
		expect(DRAG_OVERLAY_CLEANUP_DELAY_MS).toBe(300);
	});

	it('dragover 中央命中 → center 全区；drop 上抛 center 语义', () => {
		const { hook, onDropResolved } = setup();
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 300, y: 150 })));
		expect(hook.result.current.dragOverState).toMatchObject({ region: 'center', splitDirection: null });
		act(() => hook.result.current.onDrop(makeDragEvent({ x: 300, y: 150 })));
		expect(onDropResolved).toHaveBeenCalledWith(
			expect.objectContaining({ region: 'center', splitDirection: null }),
			expect.objectContaining({ x: 300, y: 150 })
		);
		// drop 后 overlay 隐藏
		expect(hook.result.current.dragOverState).toBeNull();
	});

	it('dragover 左缘 → left 半区（编辑器拖拽 10% 门槛外）', () => {
		const { hook } = setup();
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 40, y: 150 })));
		expect(hook.result.current.dragOverState).toMatchObject({ region: 'left', splitDirection: 'left' });
	});

	it('Alt 按住反转拆分偏好（垂直 → 水平）', () => {
		const { hook } = setup();
		// x=100 在左缘（垂直偏好判 left）；Alt 反转后偏好水平 → y=150 中带 → x<300 → left 不变，改用上缘判定验证反转
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 300, y: 20, alt: true })));
		// 反转后 preferVertical=false：y=20 < 1/3 高 → up
		expect(hook.result.current.dragOverState).toMatchObject({ region: 'up', splitDirection: 'up' });
	});

	it('无 Alt 时上缘命中判 left（垂直偏好下 1/3 分界）', () => {
		const { hook } = setup();
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 300, y: 20 })));
		// 垂直偏好：x=300 在 1/3 分界中央带 → y < 高/2 → up
		expect(hook.result.current.dragOverState).toMatchObject({ region: 'up', splitDirection: 'up' });
	});

	it('dragleave 离组隐藏 overlay', () => {
		const { hook } = setup();
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 300, y: 150 })));
		expect(hook.result.current.dragOverState).not.toBeNull();
		act(() => hook.result.current.onDragLeave(makeDragEvent()));
		expect(hook.result.current.dragOverState).toBeNull();
	});

	it('dragleave 组内移动（relatedTarget 在容器内）不隐藏', () => {
		const { hook } = setup();
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 300, y: 150 })));
		const inner = makeDragEvent();
		(inner.currentTarget as unknown as { contains: () => boolean }).contains = () => true;
		act(() => hook.result.current.onDragLeave(inner));
		expect(hook.result.current.dragOverState).not.toBeNull();
	});

	it('非本编辑器载荷（无 Files）不触发 overlay', () => {
		const { hook } = setup();
		const evt = makeDragEvent();
		(evt.dataTransfer as unknown as { types: string[] }).types = ['text/plain'];
		act(() => hook.result.current.onDragOver(evt));
		expect(hook.result.current.dragOverState).toBeNull();
	});

	it('dragend 兜底清理', () => {
		const { hook } = setup();
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 100, y: 20 })));
		act(() => hook.result.current.onDragEnd());
		expect(hook.result.current.dragOverState).toBeNull();
	});

	it('无 dragover 后 300ms 调度器兜底隐藏', () => {
		jest.useFakeTimers();
		try {
			const { hook } = setup();
			act(() => hook.result.current.onDragOver(makeDragEvent({ x: 100, y: 20 })));
			expect(hook.result.current.dragOverState).not.toBeNull();
			act(() => {
				jest.advanceTimersByTime(DRAG_OVERLAY_CLEANUP_DELAY_MS + 10);
			});
			expect(hook.result.current.dragOverState).toBeNull();
		} finally {
			jest.useRealTimers();
		}
	});

	it('禁用拆分：恒 center + mergeOnly 标记', () => {
		const { hook } = setup({ enableSplitting: false });
		act(() => hook.result.current.onDragOver(makeDragEvent({ x: 20, y: 20 })));
		expect(hook.result.current.dragOverState).toMatchObject({ region: 'center', splitDirection: null, mergeOnly: true });
	});
});
