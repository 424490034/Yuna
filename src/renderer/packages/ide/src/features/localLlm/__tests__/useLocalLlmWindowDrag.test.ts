/**
 * 本地模型窗口拖动 hook：拖动区域识别、位移通道与双击最大化兜底。
 */
import { renderHook, waitFor } from '@testing-library/react';
import { LOCAL_LLM_WINDOW_STATE_EVENT } from '../hooks/useLocalLlmWindowActions';
import { useLocalLlmWindowDrag } from '../hooks/useLocalLlmWindowDrag';

/** 构造带 pointer 标识的鼠标事件（jsdom 无 PointerEvent 构造器时的稳定替身） */
function pointerEvent(type: string, screenX: number, screenY: number): MouseEvent {
	const event = new MouseEvent(type, { bubbles: true, button: 0, screenX, screenY });
	Object.defineProperty(event, 'isPrimary', { value: true });
	Object.defineProperty(event, 'pointerId', { value: 1 });
	return event;
}

describe('useLocalLlmWindowDrag', () => {
	/** 测试用窗口管理桩 */
	const invoke = jest.fn(async () => ({ ok: true }));
	/** 拖动区域元素 */
	let region: HTMLDivElement;

	beforeEach(() => {
		invoke.mockClear();
		window.yunaShell = { invoke } as unknown as Window['yunaShell'];
		region = document.createElement('div');
		region.setAttribute('data-local-llm-drag-region', '');
		document.body.appendChild(region);
	});

	afterEach(() => {
		region.remove();
		window.yunaShell = undefined;
	});

	it('按住拖动区域移动时按屏幕坐标差发送窗口位移', () => {
		renderHook(() => useLocalLlmWindowDrag());
		region.dispatchEvent(pointerEvent('pointerdown', 100, 100));
		region.dispatchEvent(pointerEvent('pointermove', 112, 96));
		expect(invoke).toHaveBeenCalledWith('app:windowMoveBy', 12, -4);
	});

	it('交互件不触发拖动，按键松开后不再发送位移', () => {
		const button = document.createElement('button');
		region.appendChild(button);
		renderHook(() => useLocalLlmWindowDrag());
		button.dispatchEvent(pointerEvent('pointerdown', 100, 100));
		region.dispatchEvent(pointerEvent('pointermove', 120, 120));
		expect(invoke).not.toHaveBeenCalled();

		region.dispatchEvent(pointerEvent('pointerdown', 100, 100));
		region.dispatchEvent(pointerEvent('pointermove', 104, 100));
		region.dispatchEvent(pointerEvent('pointerup', 104, 100));
		region.dispatchEvent(pointerEvent('pointermove', 140, 100));
		expect(invoke).toHaveBeenCalledTimes(1);
	});

	it('双击拖动区域切换最大化并广播状态变化', async () => {
		const onStateChanged = jest.fn();
		window.addEventListener(LOCAL_LLM_WINDOW_STATE_EVENT, onStateChanged);
		renderHook(() => useLocalLlmWindowDrag());
		region.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		expect(invoke).toHaveBeenCalledWith('app:windowToggleMaximize');
		await waitFor(() => expect(onStateChanged).toHaveBeenCalled());
		window.removeEventListener(LOCAL_LLM_WINDOW_STATE_EVENT, onStateChanged);
	});
});
